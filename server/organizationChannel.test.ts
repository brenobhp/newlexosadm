import { describe, expect, it } from "vitest";
import {
  classifyOrganizationChannel,
  isInboundInternalContact,
  normalizeOrganizationChannel,
} from "../shared/organizationChannel";

describe("organization channel classification", () => {
  it("classifies names ending in TOTVS as AR", () => {
    expect(classifyOrganizationChannel("EMPRESA EXEMPLO - TOTVS")).toBe("AR");
  });

  it("prioritizes explicit inbound contacts", () => {
    expect(classifyOrganizationChannel("EMPRESA - TOTVS", ["Breno Henrique Pinheiro"])).toBe("INBOUND");
    expect(isInboundInternalContact("Maria Cecilia Parente Carvalho Medeiros Silva")).toBe(true);
  });

  it("defaults unclassified organizations to inbound and validates manual values", () => {
    expect(classifyOrganizationChannel("EMPRESA SEM SUFIXO")).toBe("INBOUND");
    expect(normalizeOrganizationChannel("ar")).toBe("AR");
    expect(normalizeOrganizationChannel("outro")).toBeNull();
  });
});
