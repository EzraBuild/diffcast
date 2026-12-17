import type { PreviewShots } from "../preview/capture.ts";
import type { Scene, Script } from "../script/schema.ts";

/** A scene of the film. "ui" scenes are added by us, never written by the model. */
export type StoryScene = Omit<Scene, "type"> & { type: Scene["type"] | "ui" };

/** The script plus the scenes we add. Every Script is also a Story. */
export interface Story {
  summary: string;
  scenes: StoryScene[];
}

/**
 * Adds the UI scene after the code. The model has not seen the screenshots, so the line is
 * fixed and only says what is on screen.
 */
export function withPreview(script: Script, shots: PreviewShots | undefined): Story {
  if (!shots) return script;
  const page = shots.route === "/" ? "the home page" : `the \`${shots.route}\` page`;
  const ui: StoryScene = {
    type: "ui",
    title: shots.before ? "Live site and preview" : "In the preview",
    subtitle: shots.route === "/" ? "The home page" : shots.route,
    hunk: "",
    focus: [],
    items: [],
    nodes: [],
    edges: [],
    narration: [
      {
        text: shots.before
          ? `Here is ${page}, on the live site and in the preview.`
          : `Here is ${page} in the preview deployment.`,
        refs: [],
      },
    ],
  };
  const at = script.scenes.findLastIndex((s) => s.type === "code") + 1;
  return { ...script, scenes: [...script.scenes.slice(0, at), ui, ...script.scenes.slice(at)] };
}
