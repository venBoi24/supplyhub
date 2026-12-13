// @vitest-environment node

import { describe, expect, it } from "vitest";

import {
  initialShipmentStatus,
  mapProviderType,
  mapShipmentDeliveryMethod,
} from "@/server/delivery/shipment-creation";

describe("shipment fulfilment mapping", () => {
  it("turns Independent Delivery into a SupplyHub courier shipment that matching owns", () => {
    expect(mapProviderType("DELIVERY")).toBe("SUPPLYHUB_COURIER");
    expect(mapShipmentDeliveryMethod("DELIVERY")).toBe("DELIVERY");
    expect(initialShipmentStatus("DELIVERY")).toBe("PENDING");
  });

  it("keeps a self pickup order out of matching entirely", () => {
    expect(mapProviderType("PICKUP")).toBe("SELLER");
    expect(mapShipmentDeliveryMethod("PICKUP")).toBe("STORE_PICKUP");
    expect(initialShipmentStatus("PICKUP")).toBe("READY_FOR_PICKUP");
  });
});
