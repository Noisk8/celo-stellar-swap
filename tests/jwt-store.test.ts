import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAuthToken, getAuthToken, setAuthToken } from "../lib/providers/offramp/jwt-store";

describe("SEP-10 jwt-store", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T12:00:00Z"));
  });

  afterEach(() => {
    clearAuthToken("order-a");
    clearAuthToken("order-b");
    vi.useRealTimers();
  });

  it("stores and retrieves a token scoped to an orderId", () => {
    setAuthToken("order-a", "jwt-a", 60_000);
    setAuthToken("order-b", "jwt-b", 60_000);

    expect(getAuthToken("order-a")).toBe("jwt-a");
    expect(getAuthToken("order-b")).toBe("jwt-b");
    expect(getAuthToken("order-missing")).toBeNull();
  });

  it("expires and evicts a token once its TTL has elapsed", () => {
    setAuthToken("order-a", "jwt-expiring", 5_000);
    expect(getAuthToken("order-a")).toBe("jwt-expiring");

    vi.advanceTimersByTime(5_000);
    expect(getAuthToken("order-a")).toBeNull();
  });

  it("clears only the targeted order token", () => {
    setAuthToken("order-a", "jwt-a", 60_000);
    setAuthToken("order-b", "jwt-b", 60_000);

    clearAuthToken("order-a");

    expect(getAuthToken("order-a")).toBeNull();
    expect(getAuthToken("order-b")).toBe("jwt-b");
  });
});
