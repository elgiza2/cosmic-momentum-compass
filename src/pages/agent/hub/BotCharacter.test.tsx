import { it, expect } from "vitest";
import { renderToString } from "react-dom/server";
import { BotCharacter } from "./BotCharacter";

it("renders each new character as animated SVG", () => {
  for (const shape of ["nova", "boba", "sprout"]) {
    const html = renderToString(<BotCharacter shape={shape} hex="#ff9f0a" size={96} />);
    expect(html).toContain(`data-character="${shape}"`);
    expect(html).toContain("bc-eyes");
  }
});
