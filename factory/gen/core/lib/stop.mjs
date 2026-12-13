// A build stops with a gate id and a message: "BUILD STOPPED: GATE-ID message" (SEAMS section 5).
export class Stop extends Error {
  constructor(gate, message) { super(message); this.name = 'Stop'; this.gate = gate; }
}
export const stop = (gate, message) => new Stop(gate, message);
