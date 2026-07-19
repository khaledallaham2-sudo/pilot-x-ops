import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const settingsRoute = readFileSync(join(process.cwd(), "src/routes/app.settings.tsx"), "utf8");
const appIndex = readFileSync(join(process.cwd(), "src/routes/app.index.tsx"), "utf8");
const appShell = readFileSync(join(process.cwd(), "src/components/app-shell.tsx"), "utf8");

describe("regression: /app/settings child routes render", () => {
  it("app.settings.tsx renders <Outlet /> when a child route matches", () => {
    expect(settingsRoute).toMatch(/from "@tanstack\/react-router";?[\s\S]*Outlet/);
    expect(settingsRoute).toMatch(/hasChild[\s\S]{0,200}<Outlet\s*\/>/);
    expect(settingsRoute).toMatch(/pathname !== "\/app\/settings"/);
  });
});

describe("regression: no unguarded metrics! access", () => {
  it("app.index.tsx must not use metrics! non-null assertion", () => {
    expect(appIndex.includes("metrics!")).toBe(false);
  });
});

describe("regression: app-shell membership access is fully optional-chained", () => {
  it("membership.organizations.plan must be optional-chained", () => {
    expect(appShell.includes("membership?.organizations.plan")).toBe(false);
    expect(appShell).toMatch(/membership\?\.organizations\?\.plan/);
  });
});
