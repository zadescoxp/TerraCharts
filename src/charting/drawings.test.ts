import { afterEach, expect, it, vi } from "vitest";
import type { Chart } from "klinecharts";
import { DrawingManager } from "./drawings";

const session = vi.hoisted(() => ({ user: undefined as undefined | { id: string } }));
const prefsApi = vi.hoisted(() => ({ get: vi.fn(), put: vi.fn() }));
vi.mock("@/core/entitlements", () => ({ useEntitlements: { getState: () => session } }));
vi.mock("@/auth/client", () => ({ prefsApi }));
vi.mock("klinecharts", () => ({ registerOverlay: vi.fn() }));

const instrument = "bybit:perp:BTCUSDT";
const drawing = {
  name: "horizontalStraightLine",
  points: [{ timestamp: 1234, value: 100 }],
  style: { color: "#abcdef", width: 1, fill: 0, dash: "solid" },
};

function setup() {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: storage.get.bind(storage),
    setItem: storage.set.bind(storage),
    removeItem: storage.delete.bind(storage),
  });
  const chart = { getOverlays: () => [], removeOverlay: vi.fn(), createOverlay: vi.fn() };
  return { storage, manager: new DrawingManager(chart as unknown as Chart) };
}

afterEach(() => {
  session.user = undefined;
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("keeps guest drawings separate and saves account deletions without echoing reads", async () => {
  const { manager, storage } = setup();
  storage.set(`terra:drawings:v1:${instrument}`, JSON.stringify([drawing]));
  await manager.load(instrument);
  expect(manager.getState().count).toBe(1);
  expect(prefsApi.get).not.toHaveBeenCalled();
  session.user = { id: "A" };
  prefsApi.get.mockResolvedValue({ value: [drawing, drawing] });
  await manager.load(instrument);
  expect(manager.getState().count).toBe(2);
  expect(prefsApi.put).not.toHaveBeenCalled();
  manager.removeAll();
  await Promise.resolve();
  expect(prefsApi.put).toHaveBeenCalledWith(`drawings:${instrument}`, [], { headers: { "X-Terra-User": "A" } });
  session.user = undefined;
  await manager.load(instrument);
  expect(manager.getState().count).toBe(1);
  expect(manager.getState().canUndo).toBe(false);
});

it("discards a late response after an account switch", async () => {
  const { manager } = setup();
  session.user = { id: "A" };
  let finish!: (value: unknown) => void;
  prefsApi.get.mockReturnValueOnce(new Promise(resolve => { finish = resolve; })).mockResolvedValue(null);
  const pending = manager.load(instrument);
  await Promise.resolve();
  session.user = { id: "B" };
  await manager.load(instrument);
  finish({ value: [drawing] });
  await pending;
  expect(manager.getState().count).toBe(0);
  expect(prefsApi.put).not.toHaveBeenCalled();
});
