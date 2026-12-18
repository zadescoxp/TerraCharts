import { expect, it } from "vitest";
import { takeRequest, visitorKey } from "./rateLimit";

it("allows a burst, then a steady rate, per visitor", () => {
  const now = 1_000_000;
  for (let i = 0; i < 300; i++) expect(takeRequest("203.0.113.1", now)).toBe(0);
  expect(takeRequest("203.0.113.1", now)).toBe(1);
  expect(takeRequest("203.0.113.2", now)).toBe(0);
  for (let i = 0; i < 10; i++) expect(takeRequest("203.0.113.1", now + 1000)).toBe(0);
  expect(takeRequest("203.0.113.1", now + 1000)).toBe(1);
});

it("counts an IPv6 network as one visitor", () => {
  expect(visitorKey("2001:db8:0:1::5")).toBe(visitorKey("2001:0db8:0000:0001:a:b:c:d"));
  expect(visitorKey("2001:db8:0:1::5")).not.toBe(visitorKey("2001:db8:0:2::5"));
  expect(visitorKey("2001:db8::5")).toBe("2001:db8:0:0");
});
