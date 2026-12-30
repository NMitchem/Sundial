import { allocation } from "../dist/allocation.js";
import { budgets, workload } from "./workload.mjs";

const units = 16;
const warmups = 20;
const now = () => performance.now();
const ms = (time) => time.toFixed(3);

// Each optional unit gets a unique global rank. Equal gains favor lower row
// indices, exactly as in the SDK. Within a row the ranks are increasing.
function indexRows(rows) {
  const size = rows.length * units;
  const order = new Uint32Array(size);
  const gains = new Int32Array(size);
  const sums = new Float64Array(rows.length * (units + 1));
  rows.forEach(({ gains: row }, i) => {
    for (let j = 0; j < units; j++) {
      const k = i * units + j;
      order[k] = k;
      gains[k] = row[j];
      sums[k + i + 1] = sums[k + i] + row[j];
    }
  });
  order.sort((a, b) => gains[b] - gains[a] || a - b);
  const ranks = new Uint32Array(size);
  for (let k = 0; k < size; k++) ranks[order[k]] = k;
  const range = Object.freeze({ min: 0, max: size });

  function cpu(budget) {
    const counts = new Uint32Array(rows.length);
    for (let i = 0; i < counts.length; i++) {
      let lo = 0,
        hi = units;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (ranks[i * units + mid] < budget) lo = mid + 1;
        else hi = mid;
      }
      counts[i] = lo;
    }
    return counts;
  }

  // Check the submitted allocation against the original gains, independently
  // of the rank construction. These bounded fixtures fit exactly in f64.
  function verify(budget, counts) {
    let used = 0,
      value = 0,
      lowest = Infinity,
      highest = -Infinity;
    const amounts = Array.from(counts);
    for (let i = 0; i < rows.length; i++) {
      const x = amounts[i];
      if (x > units) throw new Error("Capacity exceeded");
      used += x;
      value += sums[i * (units + 1) + x];
      if (x > 0) lowest = Math.min(lowest, rows[i].gains[x - 1]);
      if (x < units) highest = Math.max(highest, rows[i].gains[x]);
    }
    if (used !== budget || highest > lowest) throw new Error("Budget or exchange check failed");
    return Object.freeze({
      budget,
      amounts: Object.freeze(amounts),
      value,
      range,
      verified: true,
      last: budget === 0 ? null : lowest,
      marginal: budget === size ? null : highest,
    });
  }
  return { ranks, cpu, verify };
}

const shader = `
@group(0) @binding(0) var<storage, read> ranks: array<u32>;
@group(0) @binding(1) var<storage, read_write> counts: array<u32>;
@group(0) @binding(2) var<uniform> params: vec4<u32>;

@compute @workgroup_size(64)
fn allocate(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= arrayLength(&counts)) { return; }
  var lo = 0u;
  var hi = params.y;
  while (lo < hi) {
    let mid = (lo + hi) / 2u;
    if (ranks[i * params.y + mid] < params.x) { lo = mid + 1u; }
    else { hi = mid; }
  }
  counts[i] = lo;
}`;

async function gpuSearch(device, ranks, count) {
  const pipeline = await device.createComputePipelineAsync({
    layout: "auto",
    compute: { module: device.createShaderModule({ code: shader }), entryPoint: "allocate" },
  });
  const { STORAGE, COPY_DST, COPY_SRC, UNIFORM, MAP_READ } = GPUBufferUsage;
  const bytes = count * 4;
  const table = device.createBuffer({ size: ranks.byteLength, usage: STORAGE | COPY_DST });
  const output = device.createBuffer({ size: bytes, usage: STORAGE | COPY_SRC });
  const staging = device.createBuffer({ size: bytes, usage: MAP_READ | COPY_DST });
  const params = device.createBuffer({ size: 16, usage: UNIFORM | COPY_DST });
  const group = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [table, output, params].map((buffer, binding) => ({ binding, resource: { buffer } })),
  });
  device.queue.writeBuffer(table, 0, ranks);
  await device.queue.onSubmittedWorkDone();
  return {
    async run(budget, verify) {
      device.queue.writeBuffer(params, 0, new Uint32Array([budget, units, 0, 0]));
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(count / 64));
      pass.end();
      encoder.copyBufferToBuffer(output, 0, staging, 0, bytes);
      device.queue.submit([encoder.finish()]);
      await staging.mapAsync(GPUMapMode.READ);
      try {
        return verify(budget, new Uint32Array(staging.getMappedRange()));
      } finally {
        staging.unmap();
      }
    },
    destroy() {
      for (const buffer of [table, output, staging, params]) buffer.destroy();
    },
  };
}

function compare(a, b) {
  if (
    a.value !== b.value ||
    a.last !== b.last ||
    a.marginal !== b.marginal ||
    a.amounts.length !== b.amounts.length ||
    a.amounts.some((x, i) => b.amounts[i] !== x)
  ) {
    throw new Error(`Different allocation at budget ${a.budget}`);
  }
}

function summary(name, setup, times) {
  const samples = times.slice(warmups).sort((a, b) => a - b);
  const percentile = (p) => samples[Math.ceil(p * samples.length) - 1];
  return [name, ms(setup), ms(percentile(0.5)), ms(percentile(0.95))];
}

export async function measure(count, device) {
  const rows = workload(count, units);
  const start = now();
  const plan = allocation(rows);
  const ready = now();
  const index = indexRows(rows);
  const indexed = now();
  const gpu = device && (await gpuSearch(device, index.ranks, count));
  const uploaded = now();
  const sdkTimes = [],
    cpuTimes = [],
    gpuTimes = [];
  try {
    for (const budget of budgets(count * units)) {
      const before = now();
      const expected = plan.solve(budget);
      const solved = now();
      const cpu = index.verify(budget, index.cpu(budget));
      const searched = now();
      const result = gpu && (await gpu.run(budget, index.verify));
      const after = now();
      sdkTimes.push(solved - before);
      cpuTimes.push(searched - solved);
      compare(expected, cpu);
      if (result) {
        gpuTimes.push(after - searched);
        compare(expected, result);
      }
    }
  } finally {
    gpu?.destroy();
  }
  return [
    summary("SDK · CPU", ready - start, sdkTimes),
    summary("Rank search · CPU", indexed - ready, cpuTimes),
    gpu
      ? summary("Rank search · WebGPU", uploaded - ready, gpuTimes)
      : ["WebGPU unavailable", "—", "—", "—"],
  ];
}

async function run() {
  const ui = (id) => document.getElementById(id);
  ui("run").disabled = true;
  ui("results").replaceChildren();
  ui("status").textContent = "Checking the adapter…";
  let device;
  try {
    try {
      const start = now();
      const adapter = await navigator.gpu?.requestAdapter();
      if (!adapter) throw new Error("No WebGPU adapter. Try localhost or HTTPS in a WebGPU browser.");
      device = await adapter.requestDevice();
      const info = adapter.info;
      const name = info?.description || info?.vendor || "WebGPU adapter";
      const fallback = info?.isFallbackAdapter ? " (fallback)" : "";
      ui("device").textContent = `${name}${fallback} · Startup ${ms(now() - start)} ms`;
    } catch (error) {
      ui("device").textContent = `CPU only. ${error.message}`;
    }
    for (const count of [4096, 65536]) {
      const label = `${count.toLocaleString()} recipients · ${(count * units).toLocaleString()} units`;
      ui("status").textContent = `Testing ${label}…`;
      await new Promise((resolve) => setTimeout(resolve, 40));
      const results = await measure(count, device);
      const table = document.createElement("table");
      table.createCaption().textContent = label;
      const head = table.createTHead().insertRow();
      for (const text of ["Method", "Setup", "p50", "p95"]) {
        head.appendChild(document.createElement("th")).textContent = text;
      }
      const body = table.createTBody();
      for (const values of results) {
        const row = body.insertRow();
        for (const value of values) row.insertCell().textContent = value;
      }
      ui("results").appendChild(table);
    }
    ui("status").textContent = "All available methods agreed on every allocation.";
  } catch (error) {
    ui("status").textContent = `Benchmark failed. ${error.message}`;
  } finally {
    device?.destroy();
    ui("run").disabled = false;
  }
}

if (typeof document !== "undefined") document.getElementById("run").addEventListener("click", run);
