# Adaptive Audio Engine

Music and sound effects react to combat. Combat logic never calls audio directly. It emits named events on a shared event bus, and the audio manager listens. That keeps `systems/combat-controller.js` free of audio code and lets other systems react to the same events later.

## Files

| File | Role |
|---|---|
| [`systems/eventEmitter.js`](../systems/eventEmitter.js) | `EventEmitter` class (`on`, `off`, `emit`) and the shared `eventEmitter` singleton. |
| [`systems/audio.js`](../systems/audio.js) | `AudioManager`, `initAudio()`, `getAudioManager()`. |
| [`systems/combat-controller.js`](../systems/combat-controller.js) | Emits the combat events listed below. |
| [`game.js`](../game.js) | Calls `initAudio()` at the end of `initializeGame()`. |
| [`assets/audio/`](../assets/audio/) | Music loops and SFX (currently silent placeholders). |
| [`tests/systems/audio.test.js`](../tests/systems/audio.test.js), [`eventEmitter.test.js`](../tests/systems/eventEmitter.test.js), [`combat-controller.test.js`](../tests/systems/combat-controller.test.js) | Unit tests. |

## Flow

```mermaid
sequenceDiagram
  participant C as combat-controller.js
  participant E as eventEmitter
  participant A as AudioManager
  C->>E: emit("combatStart")
  E->>A: handler
  A->>A: crossFade("combat")
  C->>E: emit("playerAttack")
  E->>A: handler
  A->>A: playSFX("laser")
```

## Event reference

| Event | Emitted from (`combat-controller.js`) | Audio response |
|---|---|---|
| `combatStart` | `beginFight()`, for a fight without a boss. Also `resumeFromSave()` | Crossfade to **combat** |
| `bossPhase` | `beginFight()`, for a fight with a boss, or when a later wave brings one. Also `resumeFromSave()` | Crossfade to **boss** |
| `combatIntense` | The first time player HP is below 30% of max in a fight (guarded by `state.combat.intense`, saved with the fight). Also `resumeFromSave()` | Crossfade to **intense** |
| `combatEnd` | `applyOutcome()`, on every win and loss, before the quest step can start another fight | Crossfade to **ambient** |
| `playerAttack` | Any action with which the player hits or misses an enemy, once per action | SFX **laser** |
| `enemyAttack` | Any step in which an enemy strikes, landed or evaded, once per step | SFX **hit** |
| `explosion` | An enemy with `onDeath` damage dies (the Magma Elemental) | SFX **explosion** |
| `playerDodge` | The Dodge action | No listener yet |

Events carry no payload today. `emit(event, ...args)` supports arguments if a listener needs context (for example, the enemy name).

## Tracks and SFX

| Key | File | Type |
|---|---|---|
| `ambient` | `ambient_space.mp3` | Music, loops |
| `combat` | `combat_normal.mp3` | Music, loops |
| `intense` | `combat_intense.mp3` | Music, loops |
| `boss` | `boss_battle.mp3` | Music, loops |
| `laser`, `hit`, `explosion` | `sfx_laser.mp3`, `sfx_hit.mp3`, `sfx_explosion.mp3` | SFX, wired to events |
| `success`, `failure`, `click`, `warp` | `sfx_*.mp3` | SFX, loaded but not wired to anything yet |

To swap in real audio, replace the files in `assets/audio/` and keep the same names. No code change is needed.

## AudioManager API

```js
import { initAudio, getAudioManager } from './systems/audio.js';

const audio = initAudio();   // idempotent; returns the same instance every time
getAudioManager();           // the instance, or null before initAudio()

audio.playTrack('ambient');  // hard switch, no fade
audio.crossFade('boss', 800);// fade old out / new in over ms (default 800, 50ms steps)
audio.playSFX('laser');      // restarts the clip from 0
audio.setVolume(0.5);        // 0..1, applies to music and future SFX
audio.mute(true);            // mute(false) to restore
audio.destroy();             // removes listeners, stops music, clears fades
```

Behavior notes:

- **Autoplay policy.** Browsers block audio until the user interacts with the page, so the constructor doesn't play anything. It registers a one-time `pointerdown`/`keydown` listener on `document` that starts the ambient track, then removes itself.
- **Safe playback.** Every `play()` goes through `_safePlay()`, which swallows rejected promises and tolerates `play()` returning `undefined` (jsdom). Audio failures never break the game.
- **Crossfade** is a no-op if the requested track is already playing. Starting a new fade cancels any fade in progress. When a fade finishes, the old track is paused and rewound.
- **Settings integration.** `systems/ui/settings-ui.js` exposes a master volume slider (`#inGameVolumeSlider`) and mute toggle (`#inGameMuteAudio`) backed by `systems/settings.js` (`getVolume`/`setVolume`, `getMuted`/`setMuted`), which persist to `localStorage` under `galactic_odyssey_settings` and sync live with `AudioManager`.

## Adding a new sound

1. Drop the file into `assets/audio/`.
2. Add it to `this.tracks` (music) or `this.sfx` in the `AudioManager` constructor.
3. Emit an event from the relevant system: `eventEmitter.emit('myEvent')`.
4. Register a handler in `_wireEvents()` via `register('myEvent', () => this.playSFX('mySound'))`. Using `register` (not `eventEmitter.on` directly) lets `destroy()` clean the handler up.
5. Add a test in `tests/systems/audio.test.js`.

## Testing

jsdom doesn't implement media playback, so the tests stub `HTMLMediaElement.prototype.play`/`pause`, use Jest fake timers for crossfades, and call `_resetAudioForTesting()` between tests to drop the singleton and its listeners.

```bash
npx jest tests/systems/audio.test.js tests/systems/eventEmitter.test.js tests/systems/combat-controller.test.js
```

## Known gaps

- `combatIntense` only goes one way. If the player heals above 30%, the music stays intense until combat ends.
- There's no flee action in combat today. If one is added, it must emit `combatEnd`.
