import { describe, expect, it } from "vitest";
import { botsToAnswer, MAX_GROUP_REPLIES } from "./mentions";

const bots = [{ name: "Analyst" }, { name: "مساعد" }, { name: "Writer" }];

describe("botsToAnswer", () => {
  it("need-based: a request gets a bounded few, not every bot", () => {
    expect(botsToAnswer("plan my week please", bots)).toHaveLength(2);
    expect(botsToAnswer("سلام", bots)).toHaveLength(1);
    expect(botsToAnswer("وصلت البيت", bots)).toHaveLength(0);
  });
  it("limits the reply to mentioned bots", () => {
    expect(botsToAnswer("@مساعد help", bots).map((b) => b.name)).toEqual(["مساعد"]);
  });
  it("caps replies per message", () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ name: `Bot${i}` }));
    expect(botsToAnswer("hi", many)).toHaveLength(1);
    expect(botsToAnswer("anyone know the answer?", many)).toHaveLength(MAX_GROUP_REPLIES);
  });
});

import { personLabel } from "./mentions";
describe("personLabel", () => {
  const people = [{ id: "a", username: "ali1", displayName: "Ali" }, { id: "b", username: "ali2", displayName: "Ali" }];
  it("tells apart two people with the same name", () => expect([personLabel(people, "a"), personLabel(people, "b")]).toEqual(["Ali (@ali1)", "Ali (@ali2)"]));
});
