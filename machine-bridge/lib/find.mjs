// Looking for the machine on the network: every address of this computer's own networks is asked, on the machine port
// only, whether a fingerprint machine answers. (Only the person at this computer starts this, and only their own
// network is looked at.)
import os from "node:os";
import { probeMachine, ZkClient } from "./zk-client.mjs";

/** The networks this computer is on: [{ name, base: "192.168.1", own: "192.168.1.20" }]. */
export function localNetworks() {
  const seen = new Set();
  const out = [];
  for (const [name, addresses] of Object.entries(os.networkInterfaces())) {
    for (const a of addresses ?? []) {
      if (a.family !== "IPv4" || a.internal) continue;
      const [x, y, z] = a.address.split(".").map(Number);
      if (x === 169 && y === 254) continue; // no real network (self-assigned address)
      const base = `${x}.${y}.${z}`;
      if (seen.has(base)) continue;
      seen.add(base);
      out.push({ name, base, own: a.address });
    }
  }
  return out;
}

async function inParallel(items, limit, work) {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  });
  await Promise.all(lanes);
}

/**
 * Finds machines. `hosts` (a list of addresses) limits the search to those addresses; without it every address of
 * this computer's networks is asked. Returns [{ host, port, needsKey, serial, name }].
 */
export async function findMachines({ port = 4370, hosts, onNetworks } = {}) {
  let targets = hosts;
  if (!targets) {
    const networks = localNetworks();
    if (onNetworks) onNetworks(networks);
    targets = networks.flatMap((n) => Array.from({ length: 254 }, (_, i) => `${n.base}.${i + 1}`).filter((h) => h !== n.own));
  }
  const found = [];
  await inParallel(targets, 64, async (host) => {
    const hit = await probeMachine(host, port);
    if (hit) found.push({ host, port, needsKey: hit.needsKey, serial: null, name: null });
  });
  // For the ones that answered without a key, learn what they are (so two machines can be told apart).
  for (const f of found) {
    if (f.needsKey) continue;
    const zk = new ZkClient({ host: f.host, port: f.port, replyTimeoutMs: 4000 });
    try {
      await zk.connect();
      f.serial = await zk.option("~SerialNumber");
      f.name = (await zk.option("~DeviceName")) ?? (await zk.option("~Platform"));
    } catch {
      // it answered before; not being able to say more is fine
    } finally {
      await zk.close();
    }
  }
  return found.sort((a, b) => a.host.localeCompare(b.host, undefined, { numeric: true }));
}
