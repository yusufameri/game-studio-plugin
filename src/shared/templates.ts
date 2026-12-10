import type { GddSection } from './schemas.js';

export interface GddTemplate {
  id: string;
  label: string;
  section: GddSection;
  title: string;
  summary: string;
  content: string;
}

export const GDD_TEMPLATES: ReadonlyArray<GddTemplate> = [
  {
    id: 'vision',
    label: 'Vision & Pillars',
    section: 'vision',
    title: 'Game Overview & Vision',
    summary: 'Elevator pitch, player fantasy, design pillars, and target audience.',
    content: `# Game Overview & Vision

## High Concept
Write a one-sentence hook describing who the player is, what they do, and why the world reacts.

## Design Pillars
1. **Pillar 1 — Core Fantasy:** What the player feels every minute of play.
2. **Pillar 2 — Signature Mechanic:** The system that separates this game from peers.
3. **Pillar 3 — World Tone:** Visual and narrative mood that anchors art and audio.

## Target Audience & Reference Titles
- **Primary Audience:** Players who enjoy ...
- **Touchstones:** Reference Title A (for pacing), Reference Title B (for art tone).

## Scope Guardrails
- **In Scope for Vertical Slice:** One biome, core traversal/combat loop, one boss encounter.
- **Explicitly Out of Scope:** Multiplayer, procedural story generation, full skill tree.
`,
  },
  {
    id: 'core-loop',
    label: 'Core Gameplay Loop',
    section: 'gameplay',
    title: 'Core Gameplay Loop',
    summary: 'Second-to-second actions, minute-to-minute objectives, and macro progression.',
    content: `# Core Gameplay Loop

## Moment-to-Moment (Seconds)
1. **Observe:** Read terrain, enemy silhouettes, or environmental clues.
2. **Act:** Move, interact, dodge, or trigger primary ability.
3. **Feedback:** Immediate visual, audio, and haptic confirmation.

## Session Loop (15–30 Minutes)
1. Prepare loadout or route at the hub.
2. Venture into a zone with a clear risk/reward objective.
3. Extract or reach a checkpoint to lock in discoveries and upgrades.

## Macro Loop (Full Campaign)
- Unlock new regions, narrative revelations, and build synergies.
- Escalate mechanical mastery rather than raw stat inflation.
`,
  },
  {
    id: 'mechanic-spec',
    label: 'Mechanic Spec',
    section: 'mechanics',
    title: 'New Mechanic Specification',
    summary: 'Player inputs, rules, edge cases, tuning parameters, and game feel.',
    content: `# Mechanic Name

## Player Goal
Why the player uses this mechanic and what problem it solves.

## Controls & Inputs
| Action | Keyboard / Mouse | Gamepad | Timing / Buffer |
| --- | --- | --- | --- |
| Primary | \`Space\` / Left Click | \`A\` / \`RT\` | 120 ms input buffer |
| Cancel | \`Shift\` / Right Click | \`B\` | Active after frame 8 |

## Rules & Constraints
- **Resource Cost:** Stamina, cooldown, or ammo requirement.
- **Failure State:** What happens on mistimed input or interrupted state.
- **Interactions:** How this mechanic combines with physics, enemies, or terrain.

## Tuning Parameters
- Cooldown: \`1.2s\`
- Startup / Active / Recovery: \`4f / 10f / 8f\`
`,
  },
  {
    id: 'character-sheet',
    label: 'Character Sheet',
    section: 'characters',
    title: 'Character Profile',
    summary: 'Role, silhouette, personality, backstory, and gameplay traits.',
    content: `# Character Name

## Role & Archetype
Protagonist / Companion / Antagonist — one-line dramatic function.

## Visual Silhouette & Key Props
- **Silhouette:** Tall asymmetric cloak, glowing lantern staff.
- **Palette:** Weathered slate, oxidized copper, warm amber accent.
- **Signature Prop:** Item they always carry and use in animation.

## Voice & Motivation
- **Wants:** Immediate plot objective.
- **Needs:** Deeper emotional arc.
- **Speech Cadence:** Short, observant, dry humor.

## Gameplay Abilities
- **Passive:** Environmental perception or traversal advantage.
- **Active:** Signature interaction or combat skill.
`,
  },
  {
    id: 'level-beat',
    label: 'Level Beat Sheet',
    section: 'levels',
    title: 'Level Beat Sheet',
    summary: 'Pacing beats, landmark sightlines, encounters, and environmental storytelling.',
    content: `# Level Name

## Narrative & Mechanical Goal
What new skill this level teaches, tests, and twists.

## Landmarks & Sightlines
- **Opening Vista:** Immediate distant goal visible on entry.
- **Midpoint Anchor:** Recognizable structure that orients the player.

## Pacing Beats
| Beat | Space | Pacing | Mechanics Tested | Story Clue |
| --- | --- | --- | --- | --- |
| 1. Arrival | Safe overlook | Calm | Camera framing & movement | Ruined bridge |
| 2. Escalation | Narrow causeway | Tense | Timing & traversal | Abandoned camp |
| 3. Climax | Bell tower arena | Peak | Combined mastery | Final inscription |
`,
  },
  {
    id: 'art-audio',
    label: 'Art & Audio Direction',
    section: 'art-audio',
    title: 'Art & Audio Direction',
    summary: 'Shape language, lighting rules, UI guidelines, music stems, and SFX pillars.',
    content: `# Art & Audio Direction

## Visual Rules
- **Shape Language:** Organic curves for natural zones, sharp monoliths for ancient tech.
- **Value & Lighting:** Keep playable foreground readable with clear rim lighting and atmospheric depth.
- **Color Palette:** 60% muted environment tones, 30% structural midtones, 10% interactive highlights.

## UI & HUD Philosophy
- Diegetic indicators first; keep HUD elements minimal and edge-aligned.

## Audio Pillars
- **Music:** Adaptive layers that crossfade between exploration, tension, and combat.
- **SFX:** Grounded foley layered with distinct harmonic cues for interactive objects.
`,
  },
];

export function getDefaultContentForSection(section: GddSection, title: string): string {
  const match = GDD_TEMPLATES.find((t) => t.section === section);
  if (match) {
    return match.content.replace(/^# .+$/m, `# ${title}`);
  }
  return `# ${title}\n\n## Overview\nDescribe the core goals, rules, and open questions for this section.\n`;
}
