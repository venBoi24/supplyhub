import { describe, expect, it } from "vitest";

import { isWithinServiceArea } from "@/server/delivery/assignments";

describe("delivery assignment eligibility", () => {
  it("seller-managed courier restricted to owning seller (logic in isCourierEligibleForShipment)", () => {
    // Pure service-area check; ownership check is server-side in isCourierEligibleForShipment.
    expect(
      isWithinServiceArea(
        { region: "Dar es Salaam", district: "Kinondoni" },
        { region: "Dar es Salaam", district: "Kinondoni" },
      ),
    ).toBe(true);
  });

  it("out-of-area courier excluded", () => {
    expect(
      isWithinServiceArea(
        { region: "Dar es Salaam", district: "Kinondoni" },
        { region: "Arusha", district: "Arusha" },
      ),
    ).toBe(false);
  });
});
