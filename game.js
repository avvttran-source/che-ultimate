const BUILD = "1795104255"; // bumped on every publish so browsers fetch fresh files
const A = (p) => `${p}?v=${BUILD}`;
/* Che Ultimate · Milestone 1
 * Placeholder dog walking and jumping through Ave's level art, plus code lighting.
 * Collision: top edges of every brown shape in the platforms layer (level1.json).
 * Units: base pixels at 640x360; speeds in px/s, gravity in px/s².
 */

// ---------- tunable feel (sliders edit these) ----------
const TUNING = {
  walkSpeed: 110,      // medium trot
  accel: 1100,         // how fast the dog reaches walk speed on the ground
  airControl: 0.95,    // share of ground accel available mid-air
  jumpStrength: 367,   // initial upward speed
  gravity: 520,        // lower = floatier
  maxFall: 280,        // terminal fall speed (low = gentle descent)
  jumpCut: 0.7,        // releasing jump early keeps this share of upward speed
};
const SLIDERS = [
  ["walkSpeed", "Walk speed", 60, 200, 1],
  ["accel", "Walk acceleration", 300, 3000, 10],
  ["airControl", "Air control", 0.2, 1, 0.05],
  ["jumpStrength", "Jump strength", 180, 450, 1],
  ["gravity", "Gravity (lower = floatier)", 300, 1400, 10],
  ["maxFall", "Max fall speed", 120, 600, 5],
  ["jumpCut", "Short-hop (lower = shorter tap jumps)", 0.1, 1, 0.05],
];

// ---------- lighting (code effects, toggles in the panel) ----------
const LIGHTING = { beams: true, glow: false, motes: true, vignette: true, strength: 1.5 }; // glow off: it read as a shadow jumping with the dog

// Only the plain sky gradient drifts; every drawn layer stays locked together
// so nothing slides out from behind what hides it in Ave's composition.
const PARALLAX = { sky: 0.5, strands: 1, clouds_purple: 1, clouds_pink: 1, trees: 1, platforms: 1 };
let parallaxOn = true;
const COLLECTED = new Set(); // sparkle ids collected this session (kept on restart, per 02)
let renderedOn = true; // light rendering pass (moss, shading, rim light); collision unchanged

// movement constants (not on sliders)
const COYOTE = 0.1;      // can still jump this long after walking off an edge
const BUFFER = 0.1;      // a jump pressed this early before landing still counts
const CLIMB = 3;         // per 1px of walking, the dog can step up this much (steep slopes ok)
const STEP_DOWN = 8;     // per 1px of walking, stick to the surface over drops this deep
const FOOT_HALF = 10;    // dog stands on surfaces within ±10px of its centre (dog is 48px wide)
const POP_UP = 14;       // landing inside a branch this close to its top pops the dog onto it
const LIVES = 3;
const SPAWN_X = 130;      // flat ground just right of the steep left edge

const VIEW_W = 640, VIEW_H = 360;

// ---------- studio intro: Ave's "Bobatoot Studios" card ----------
class Intro extends Phaser.Scene {
  constructor() { super("intro"); }

  preload() {
    this.load.json("titlehd", A("assets/hd/title_hd.json"));
    this.load.spritesheet("hearts", A("assets/ui/hearts.png"), { frameWidth: 15, frameHeight: 13 });
    this.load.image("icon_pause", A("assets/ui/icon_pause.png"));
    this.load.spritesheet("icon_sound", A("assets/ui/icon_sound.png"), { frameWidth: 13, frameHeight: 12 });
    this.load.json("level1", A("assets/level/level1.json"));
    this.load.spritesheet("dogsheet", A("assets/dog/dog_sheet.png"), { frameWidth: 48, frameHeight: 33 });
    this.load.image("dogtail", A("assets/dog/dog_tail.png"));
    this.load.spritesheet("enemy1", A("assets/enemy/enemy1_sheet.png"), { frameWidth: 48, frameHeight: 55 });
    for (const p of ["outer", "mid", "core"]) this.load.image(`goal_flame_${p}`, A(`assets/goal/goal_flame_${p}.png`));
    this.load.image("goal_lychee", A("assets/goal/goal_lychee.png"));
    this.load.audio("sfx_sparkle", A("assets/audio/sfx_sparkle.mp3"));
    this.load.audio("sfx_land", A("assets/audio/sfx_land.mp3"));
    for (const k of ["jump", "hurt", "shoot", "click"]) this.load.audio(`sfx_${k}`, A(`assets/audio/sfx_${k}.mp3`));
    for (const p of ["twinkle_rings", "twinkle_rings_small", "sparkle_star", "sparkle_rings", "sparkle_icon"]) this.load.image(p, A(`assets/props/${p}.png`));
    this.load.once("filecomplete-json-level1", (key, type, data) => {
      for (const name of data.layers)
        for (let i = 0; i < data.chunks; i++)
          for (const p of ["", "p_"]) this.load.image(`${p}${name}_${i}`, A(`assets/level/${p}${name}_${i}.png`));
    });
  }

  create() {
    this.cameras.main.setBackgroundColor("#f8f8f8");
    // warm the browser cache for the full-res title art while the logo shows
    for (const f of ["title_bg", "title_logo", "btn_start", "btn_store", "btn_settings", "cursor", "spark0", "spark1", "spark2", "spark3"]) new Image().src = A(`assets/hd/${f}.png`);
    const studio = document.getElementById("studio");
    studio.classList.add("show");
    requestAnimationFrame(() => studio.classList.add("logo"));      // logo fades in (0.8s)
    let leaving = false;
    const leave = () => {
      if (leaving) return; leaving = true;
      studio.classList.remove("logo");                                // logo fades out
      this.time.delayedCall(700, () => {
        const go = () => this.scene.start("title");
        (document.fonts ? document.fonts.load("8px Silkscreen").catch(() => {}) : Promise.resolve()).then(go, go);
      });
    };
    this.time.delayedCall(800 + 1800, leave);
    // any key or click skips ahead
    this.input.keyboard.once("keydown", leave);
    this.input.once("pointerdown", leave);
    document.getElementById("overlay").onclick = null;
  }
}



// ---------- audio (Ave's picks): lo-fi music, sparkle shine, landing poof ----------
const musicVol = () => (SETTINGS.music / 100) * 0.35;   // track is loud next to the effects, so it sits lower
const sfxVol = () => SETTINGS.sfx / 100;
function startMusic(scene) {
  const game = scene.game;
  if (game.__music || game.__musicLoading) return;
  const begin = () => {
    if (game.__music) return;
    game.__music = game.sound.add("music", { loop: true, volume: musicVol() });
    const play = () => game.__music.play();
    game.sound.locked ? game.sound.once("unlocked", play) : play();   // browsers allow sound after the first click/key
  };
  if (scene.cache.audio.exists("music")) return begin();
  game.__musicLoading = true;
  // if this screen closes before the track finishes downloading, let the next screen try again
  scene.events.once("shutdown", () => { if (!game.__music) game.__musicLoading = false; });
  scene.load.audio("music", A("assets/audio/music_lofi.mp3"));
  scene.load.once("complete", () => { game.__musicLoading = false; begin(); });
  scene.load.start();
}
const sfx = (scene, key, vol = 1, detune = 0) => { try { scene.sound.play(key, { volume: sfxVol() * vol, detune }); } catch (_) {} };

// ---------- shared menu look (matches Ave's title art) ----------
const MENU = { bg: 0xdfcdce, band: 0x322021, ink: "#2b1416", inkHex: 0x2b1416, font: "Silkscreen, monospace" };
const SETTINGS = (() => {
  const d = { music: 80, sfx: 80 };
  try { return Object.assign(d, JSON.parse(localStorage.getItem("che_settings") || "{}")); } catch (_) { return d; }
})();
const saveSettings = () => { try { localStorage.setItem("che_settings", JSON.stringify(SETTINGS)); } catch (_) {} };

// a vertical list of clickable/keyboard items with Ave's sparkle as the cursor
function menuList(scene, items, opts = {}) {
  let sel = 0;
  const cursor = scene.add.image(0, 0, "sparkle_icon").setDepth(50);
  const place = () => {
    items.forEach((it, i) => {
      const on = i === sel;
      scene.tweens.killTweensOf(it.obj);
      scene.tweens.add({ targets: it.obj, scale: on ? 1.08 : 1, duration: 120, ease: "Quad.easeOut" });
      if (it.obj.setTint && !it.noTint) on ? it.obj.setTint(0xffffff) : it.obj.clearTint();
    });
    const o = items[sel].obj;
    cursor.setPosition(Math.round(o.x - o.displayWidth * (o.originX) - 16), Math.round(o.y - o.displayHeight * (o.originY - 0.5)));
  };
  const select = (i) => { sel = (i + items.length) % items.length; place(); };
  const activate = (i = sel) => {
    const o = items[i].obj;
    scene.tweens.add({ targets: o, scale: 0.94, duration: 70, yoyo: true });
    scene.time.delayedCall(90, () => items[i].action && items[i].action());
  };
  items.forEach((it, i) => {
    it.obj.setInteractive({ useHandCursor: true });
    it.obj.on("pointerover", () => select(i));
    it.obj.on("pointerdown", () => { select(i); activate(i); });
  });
  const kb = scene.input.keyboard;
  kb.on("keydown-UP", () => select(sel - 1)); kb.on("keydown-W", () => select(sel - 1));
  kb.on("keydown-DOWN", () => select(sel + 1)); kb.on("keydown-S", () => select(sel + 1));
  kb.on("keydown-ENTER", () => activate()); kb.on("keydown-SPACE", () => activate());
  kb.on("keydown-LEFT", () => items[sel].left && items[sel].left());
  kb.on("keydown-RIGHT", () => items[sel].right && items[sel].right());
  scene.tweens.add({ targets: cursor, alpha: { from: 1, to: 0.6 }, duration: 700, yoyo: true, repeat: -1 });
  select(opts.start || 0);
  return { select, activate };
}

// ---------- title screen (Ave's art) ----------
class Title extends Phaser.Scene {
  constructor() { super("title"); }
  create() {
    const meta = this.cache.json.get("titlehd");
    const studio = document.getElementById("studio"), whiteout = document.getElementById("whiteout");
    const root = document.getElementById("title");
    const at = (el, [x, y, w, h]) => Object.assign(el.style, { left: x + "%", top: y + "%", width: w + "%", height: h + "%" });
    const BTN_UP = 0.5; // Ave: buttons nudged up slightly, but clear of the CHE ULTIMATE lettering (% of screen height)
    for (const k of ["start", "store", "settings"]) meta.buttons[k] = [meta.buttons[k][0], meta.buttons[k][1] - BTN_UP, meta.buttons[k][2], meta.buttons[k][3]];
    root.innerHTML = "";
    const bg = document.createElement("img"); bg.className = "full"; bg.src = A("assets/hd/title_bg.png"); root.appendChild(bg);
    meta.sparks.forEach((box, i) => {
      const im = document.createElement("img"); im.className = "spark"; im.src = A(`assets/hd/spark${i}.png`);
      at(im, box);
      root.appendChild(im);
    });
    const logo = document.createElement("img"); logo.id = "tlogo"; logo.src = A("assets/hd/title_logo.png"); logo.alt = "Che Ultimate";
    at(logo, meta.logo); root.appendChild(logo);                      // only ambient motion: the logo gently bobs
    const cursor = document.createElement("img"); cursor.id = "tcursor"; cursor.src = A("assets/hd/cursor.png"); root.appendChild(cursor);
    const keys = ["start", "store", "settings"];
    const btns = keys.map((k, i) => {
      const b = document.createElement("button"); b.className = "tbtn"; b.setAttribute("aria-label", k);
      at(b, meta.buttons[k]);
      const im = document.createElement("img"); im.src = A(`assets/hd/btn_${k}.png`); im.alt = k.toUpperCase(); b.appendChild(im);
      b.onmouseenter = () => select(i);
      b.onclick = () => { select(i); activate(); };
      root.appendChild(b); return b;
    });
    let sel = 0, busy = false;
    const select = (i) => {
      sel = (i + keys.length) % keys.length;
      btns.forEach((b, j) => b.classList.toggle("sel", j === sel));
      const [x, y, , h] = meta.buttons[keys[sel]];
      const ch = 3.6 * 16 / 9;
      Object.assign(cursor.style, { left: (x - 4.2) + "%", top: (y + h / 2 - ch / 2) + "%" });
    };
    const hide = () => { root.classList.remove("show"); };
    const activate = () => {
      if (busy) return; busy = true;
      sfx(this, "sfx_click", 0.7);
      const k = keys[sel];
      if (k === "start") {
        whiteout.classList.add("on");
        setTimeout(() => { hide(); this.scene.start("level"); }, 470);   // the level lifts the white cover once it has drawn
      } else { hide(); this.scene.start("menu", { mode: k, back: "title" }); }
    };
    const kb = this.input.keyboard;
    kb.on("keydown-UP", () => select(sel - 1)); kb.on("keydown-W", () => select(sel - 1));
    kb.on("keydown-DOWN", () => select(sel + 1)); kb.on("keydown-S", () => select(sel + 1));
    kb.on("keydown-ENTER", activate); kb.on("keydown-SPACE", activate);
    select(0);
    startMusic(this);
    studio.classList.remove("show");
    root.classList.add("show");
    this.events.once("shutdown", hide);
  }
}

// ---------- settings / store screens: full-res HTML, same look as the title ----------
class Menu extends Phaser.Scene {
  constructor() { super("menu"); }
  create(data) {
    this.cameras.main.setBackgroundColor("#dfcdce");
    const back = data.back || "title";
    const root = document.getElementById("menu");
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
    root.innerHTML = "";
    root.append(el("div", "band top"), el("div", "band bot"));
    const inner = el("div", "inner"); root.appendChild(inner);
    const cursor = el("img"); cursor.id = "mcursor"; cursor.src = A("assets/hd/cursor.png"); cursor.alt = ""; inner.appendChild(cursor);
    const items = [];
    const addItem = (label, actions) => {
      const b = el("button", "mitem"); b.innerHTML = label; inner.appendChild(b);
      const it = { b, ...actions }; items.push(it);
      b.onmouseenter = () => select(items.indexOf(it));
      b.onclick = (e) => {
        select(items.indexOf(it));
        const arrow = e.target.closest(".arrow");
        sfx(this, "sfx_click", 0.7);
        if (arrow && arrow.dataset.dir === "-" && it.left) it.left();
        else if (arrow && arrow.dataset.dir === "+" && it.right) it.right();
        else if (it.action) it.action();
      };
      return it;
    };
    let sel = 0;
    const select = (i) => {
      sel = (i + items.length) % items.length;
      items.forEach((it, j) => it.b.classList.toggle("sel", j === sel));
      const b = items[sel].b;
      cursor.style.left = `calc(${b.offsetLeft}px - 9cqh)`;
      cursor.style.top = `${b.offsetTop + b.offsetHeight / 2}px`;
      cursor.style.transform = "translateY(-50%)";
      cursor.classList.add("on");
    };
    const leave = () => { root.classList.remove("show"); this.scene.start(back); };

    if (data.mode === "end") {
      const total = (this.cache.json.get("level1").sparkles || []).length;
      inner.append(el("h2", null, "LEVEL COMPLETE"), el("p", "note", "LYCHEE COLLECTED"));
      const c = el("div", "count"); const ic = el("img"); ic.src = A("assets/hd/cursor.png"); ic.alt = "sparkles";
      c.append(ic, el("span", null, `x${COLLECTED.size} / ${total} SPARKLES`)); inner.appendChild(c);
      inner.appendChild(el("p", "muted", "MORE LEVELS COMING SOON"));
      inner.appendChild(el("div", "gap"));
      addItem("PLAY AGAIN", { action: () => { COLLECTED.clear(); root.classList.remove("show"); this.scene.start("level"); } });
      addItem("TITLE", { action: leave });
    } else if (data.mode === "store") {
      inner.append(el("h2", null, "STORE"), el("p", "note", "COMING SOON"));
      const c = el("div", "count"); const ic = el("img"); ic.src = A("assets/hd/cursor.png"); ic.alt = "sparkles";
      c.append(ic, el("span", null, `x${COLLECTED.size} SPARKLES SAVED`)); inner.appendChild(c);
      inner.appendChild(el("div", "gap"));
      addItem("BACK", { action: leave });
    } else {
      inner.appendChild(el("h2", null, "SETTINGS"));
      const vol = (label, key) => {
        const html = () => `${label} <span class="arrow" data-dir="-">&lt;</span>${String(SETTINGS[key]).padStart(3, " ")}%<span class="arrow" data-dir="+">&gt;</span>`;
        const set = (d) => {
          SETTINGS[key] = Phaser.Math.Clamp(SETTINGS[key] + d, 0, 100); it.b.innerHTML = html(); saveSettings();
          if (key === "music" && this.game.__music) this.game.__music.setVolume(musicVol());
          if (key === "sfx") sfx(this, "sfx_sparkle", 0.6);                       // preview the new effects volume
        };
        const it = addItem(html(), { left: () => set(-10), right: () => set(10), action: () => set(SETTINGS[key] >= 100 ? -100 : 10) });
        return it;
      };
      vol("MUSIC", "music"); vol("SOUND", "sfx");
      const fsLabel = () => `FULLSCREEN ${document.fullscreenElement ? "ON" : "OFF"}`;
      const fsIt = addItem(fsLabel(), {
        action: () => {
          const g = document.getElementById("game");
          const p = document.fullscreenElement ? document.exitFullscreen() : g.requestFullscreen && g.requestFullscreen();
          Promise.resolve(p).catch(() => {}).finally(() => setTimeout(() => { fsIt.b.textContent = fsLabel(); select(sel); }, 200));
        },
      });
      fsIt.left = fsIt.right = fsIt.action;
      const ctl = el("div"); ctl.style.margin = "1cqh 0 3cqh";
      ctl.append(el("p", "muted", "LEFT / RIGHT  WALK   ·   UP / SPACE  JUMP (HOLD = HIGHER)"), el("p", "muted", "ESC / P  PAUSE"));
      inner.appendChild(ctl);
      addItem("BACK", { action: leave });
    }
    const kb = this.input.keyboard;
    kb.on("keydown-UP", () => select(sel - 1)); kb.on("keydown-W", () => select(sel - 1));
    kb.on("keydown-DOWN", () => select(sel + 1)); kb.on("keydown-S", () => select(sel + 1));
    kb.on("keydown-LEFT", () => items[sel].left && items[sel].left());
    kb.on("keydown-RIGHT", () => items[sel].right && items[sel].right());
    const press = () => { sfx(this, "sfx_click", 0.7); items[sel].action && items[sel].action(); };
    kb.on("keydown-ENTER", press);
    kb.on("keydown-SPACE", press);
    kb.on("keydown-ESC", () => { sfx(this, "sfx_click", 0.7); leave(); });
    root.classList.add("show");
    requestAnimationFrame(() => select(0));
    this.events.once("shutdown", () => root.classList.remove("show"));
  }
}

class Level extends Phaser.Scene {
  constructor() { super("level"); }

  preload() {} // everything is loaded during the studio intro

  create() {
    const data = this.cache.json.get("level1");
    this.levelW = data.width;
    this.surfaces = data.surfaces;
    this.runs = data.runs;

    // layers, back to front (depth 0, 10, 20 ...)
    this.layerImages = [];
    data.layers.forEach((name, li) => {
      for (let i = 0; i < data.chunks; i++) {
        const img = this.add.image(i * data.chunk, 0, `${name}_${i}`).setOrigin(0, 0).setDepth(li * 10);
        img.layerName = name; img.chunk = i;
        this.layerImages.push(img);
      }
    });
    this.applyParallax();
    this.applyRendered();
    const treesDepth = data.layers.indexOf("trees") * 10;

    this.makeTextures();
    this.createLighting(treesDepth);
    this.createTwinkles(treesDepth);
    this.createSparkles();
    this.createEnemies();
    this.createGoal();
    this.createHUD();
    this.createPauseUI();

    // Ave's dog: body sprite (her pixels, 48x33) + her tail cut out so code can wag it
    this.anims.create({ key: "walk", frames: this.anims.generateFrameNumbers("dogsheet", { frames: [1, 2, 3, 4] }), frameRate: 10, repeat: -1 });
    this.dogTail = this.add.image(-18, -18, "dogtail").setOrigin(5 / 6, 8 / 11);
    this.dogBody = this.add.sprite(0, 0, "dogsheet", 0).setOrigin(0.5, 1);
    this.dog = this.add.container(0, 0, [this.dogTail, this.dogBody]).setDepth(100);
    // blend the dog into the scene: warm ambient tint (matches the pink light) + contact shadow
    this.dogBody.setTint(0xf6ebef); this.dogTail.setTint(0xf6ebef);
    this.dogShadow = this.add.image(0, 0, "shadow").setDepth(99.5);
    this.dogScale = { x: 1, y: 1 };
    this.state = { x: 0, y: 0, vx: 0, vy: 0, grounded: false, coyote: 0, buffer: 0, facing: 1 };
    this.respawn(true);

    // camera
    const cam = this.cameras.main;
    cam.setBounds(0, 0, this.levelW, VIEW_H);
    cam.startFollow(this.dog, true, 0.12, 0);
    cam.setRoundPixels(true);

    // input
    this.keys = this.input.keyboard.addKeys({ left: "LEFT", right: "RIGHT", up: "UP", space: "SPACE", r: "R" });
    const onJumpDown = () => { this.state.buffer = BUFFER; };
    const onJumpUp = () => { if (this.state.vy < 0) this.state.vy *= TUNING.jumpCut; };
    this.keys.up.on("down", onJumpDown); this.keys.space.on("down", onJumpDown);
    this.keys.up.on("up", onJumpUp); this.keys.space.on("up", onJumpUp);
    this.keys.r.on("down", () => { if (!this.paused) this.respawn(); });

    // lift the white cover only after the level has rendered a couple of frames (no pop-in / hitch)
    // wait until frames are coming steadily (heavy first frames happen behind the white), then fade
    let steady = 0, waited = 0, last = performance.now();
    const lift = () => {
      const now = performance.now(), dtMs = now - last; last = now; waited += dtMs;
      steady = dtMs < 34 ? steady + 1 : 0;
      if (steady < 5 && waited < 1500) return;
      this.events.off("postupdate", lift);
      const w = document.getElementById("whiteout");
      w.classList.add("slow"); w.classList.remove("on");
      setTimeout(() => w.classList.remove("slow"), 900);
    };
    this.events.on("postupdate", lift);
    startMusic(this);
    window.__game = this; // for testing
  }

  // ---------- textures made in code ----------
  makeTextures() {
    const tex = this.textures;
    const canvasTex = (key, w, h, draw) => {
      if (tex.exists(key)) return;
      const t = tex.createCanvas(key, w, h); draw(t.getContext(), w, h); t.refresh();
    };
    canvasTex("beam", 56, 440, (c, w, h) => { // soft vertical light shaft
      const gx = c.createLinearGradient(0, 0, w, 0);
      gx.addColorStop(0, "rgba(255,255,255,0)"); gx.addColorStop(0.5, "rgba(255,255,255,1)"); gx.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = gx; c.fillRect(0, 0, w, h);
      c.globalCompositeOperation = "destination-in";
      const gy = c.createLinearGradient(0, 0, 0, h);
      gy.addColorStop(0, "rgba(0,0,0,1)"); gy.addColorStop(0.75, "rgba(0,0,0,0.5)"); gy.addColorStop(1, "rgba(0,0,0,0)");
      c.fillStyle = gy; c.fillRect(0, 0, w, h);
    });
    canvasTex("glow", 128, 128, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
    canvasTex("shadow", 40, 8, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
      g.addColorStop(0, "rgba(42,24,40,0.55)"); g.addColorStop(1, "rgba(42,24,40,0)");
      c.setTransform(1, 0, 0, h / w, 0, 0); c.fillStyle = g; c.fillRect(0, 0, w, w);
    });
    canvasTex("mote", 4, 4, (c) => {
      c.fillStyle = "rgba(255,255,255,0.6)"; c.fillRect(0, 1, 4, 2); c.fillRect(1, 0, 2, 4);
      c.fillStyle = "#fff"; c.fillRect(1, 1, 2, 2);
    });
    canvasTex("vignette", VIEW_W, VIEW_H, (c, w, h) => {
      const g = c.createRadialGradient(w / 2, h * 0.45, h * 0.35, w / 2, h * 0.45, w * 0.62);
      g.addColorStop(0, "rgba(42,28,46,0)"); g.addColorStop(1, "rgba(42,28,46,0.5)");
      c.fillStyle = g; c.fillRect(0, 0, w, h);
    });
  }

  // ---------- lighting ----------
  createLighting(treesDepth) {
    // light shafts slanting down through the trees (in front of trees, behind platforms)
    this.beams = [];
    for (let i = 0; i < 11; i++) {
      const x = 180 + i * 580 + ((i * 197) % 240);
      const b = this.add.image(x, -40, "beam").setOrigin(0.5, 0).setDepth(treesDepth + 5)
        .setRotation(-0.38).setBlendMode(Phaser.BlendModes.SCREEN).setTint(0xfff0d8)
        .setScale(0.8 + (i % 3) * 0.35, 1);
      b.pulse = { v: 0.16 };
      this.tweens.add({ targets: b.pulse, v: 0.32, duration: 2600 + (i % 4) * 700, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: i * 300 });
      this.beams.push(b);
    }
    // warm glow around the dog
    this.dogGlow = this.add.image(0, 0, "glow").setDepth(99).setBlendMode(Phaser.BlendModes.SCREEN).setTint(0xffe2c4);
    // floating light motes drifting up through the screen
    this.motes = this.add.particles(0, 0, "mote", {
      x: { min: 0, max: VIEW_W }, y: { min: 40, max: VIEW_H + 10 },
      lifespan: { min: 5000, max: 9000 }, speedY: { min: -10, max: -3 }, speedX: { min: -5, max: 5 },
      scale: { min: 0.5, max: 1 }, alpha: { values: [0, 0.85, 0] }, frequency: 220, quantity: 1,
      blendMode: Phaser.BlendModes.SCREEN, tint: 0xfff6e8,
    }).setScrollFactor(0).setDepth(110);
    this.motes.fastForward(6000); // start already populated
    // soft dark edges
    this.vignette = this.add.image(0, 0, "vignette").setOrigin(0, 0).setScrollFactor(0).setDepth(200);
  }

  // Ave's ring + star line art, scattered through the air and twinkling
  createTwinkles(treesDepth) {
    const kinds = ["twinkle_rings", "twinkle_rings_small", "twinkle_rings_small"]; // rings only (Ave removed the stars)
    let seed = 11;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const clearOfPlatforms = (x, y, w, h) => {
      for (let cx = Math.max(0, x - w / 2 - 6); cx < Math.min(this.levelW, x + w / 2 + 6); cx += 3)
        for (const [t, b] of this.runs[Math.round(cx)]) if (b >= y - h / 2 - 8 && t <= y + h / 2 + 8) return false;
      return true;
    };
    this.twinkles = [];
    for (let x = 90; x < this.levelW - 60; x += 95 + rand() * 90) {
      const key = kinds[Math.floor(rand() * kinds.length)];
      const y = 30 + rand() * 210;
      const img = this.textures.get(key).getSourceImage();
      if (!clearOfPlatforms(x, y, img.width, img.height)) continue;
      const t = this.add.image(Math.round(x), Math.round(y), key).setDepth(treesDepth + 6).setFlipX(rand() < 0.5);
      const star = key === "twinkle_star";
      t.baseY = t.y; t.bobPhase = rand() * 6.28; t.setAlpha(0.3);
      this.tweens.add({ targets: t, alpha: { from: 0.25, to: star ? 1 : 0.85 }, duration: (star ? 700 : 1400) + rand() * 1400,
        yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: rand() * 2500 });
      this.twinkles.push(t);
    }
  }


  // ---------- enemies: Ave's angry lychee (behaviour from 02) ----------
  createEnemies() {
    if (!this.anims.exists("e_walk"))
      this.anims.create({ key: "e_walk", frames: this.anims.generateFrameNumbers("enemy1", { frames: [1, 0, 3, 0] }), frameRate: 9, repeat: -1 });
    if (!this.textures.exists("seed")) { // PLACEHOLDER projectile until Ave draws one (her lychee colours)
      const t = this.textures.createCanvas("seed", 9, 9), c = t.getContext();
      c.fillStyle = "#5a1618"; c.beginPath(); c.arc(4.5, 4.5, 4.5, 0, 7); c.fill();
      c.fillStyle = "#e0565c"; c.beginPath(); c.arc(4.5, 4.5, 3.2, 0, 7); c.fill();
      c.fillStyle = "#68e0d8"; c.fillRect(3, 2, 2, 2); t.refresh();
    }
    if (!this.textures.exists("puff")) {   // smoke puff in the dog style: soft off-white ball, mauve outline, cool shade
      const t = this.textures.createCanvas("puff", 13, 13), c = t.getContext();
      const disc = (r, col) => { c.fillStyle = col; for (let y = 0; y < 13; y++) for (let x = 0; x < 13; x++) if ((x - 6) ** 2 + (y - 6) ** 2 <= r * r) c.fillRect(x, y, 1, 1); };
      disc(6.2, "#8d7c84"); disc(5.2, "#f3eef0");
      c.fillStyle = "#dcdcea"; for (let y = 7; y < 12; y++) for (let x = 6; x < 12; x++) if ((x - 6) ** 2 + (y - 6) ** 2 <= 27 && (x - 6) ** 2 + (y - 6) ** 2 >= 9) c.fillRect(x, y, 1, 1);
      t.refresh();
    }
    const data = this.cache.json.get("level1");
    this.projectiles = [];
    this.enemies = (data.enemies || []).map(([x, y, minX, maxX]) => ({
      home: { x, y }, minX, maxX,
      sprite: this.add.sprite(x, y, "enemy1", 0).setOrigin(0.5, 1).setDepth(98),
    }));
    this.resetEnemies();
  }

  resetEnemies() {
    if (!this.enemies) return;
    for (const p of this.projectiles) p.img.destroy();
    this.projectiles = [];
    for (const e of this.enemies) {
      // always stand on the ground directly below the spawn point
      const ground = this.findSurface(e.home.x, e.home.y, 6, 200);
      if (ground !== null) e.home.y = ground;
      Object.assign(e, { x: e.home.x, y: e.home.y, state: "dormant", t: 0, shootT: 0.9, facing: -1, squash: 1 });
      this.tweens.killTweensOf(e.sprite);
      e.sprite.setVisible(true).setAlpha(1).setScale(1).setFrame(0).setPosition(e.x, e.y).anims.stop();
    }
  }

  poofEnemy(e) {
    e.state = "dead";
    sfx(this, "sfx_land", 0.9, -350);                 // Ave's poof, pitched lower for the enemy
    e.sprite.anims.stop();
    this.tweens.add({ targets: e.sprite, scaleX: 1.35, scaleY: 0.55, duration: 90, yoyo: false,           // squish...
      onComplete: () => this.tweens.add({ targets: e.sprite, alpha: 0, scale: 1.4, duration: 140,       // ...then poof
        onComplete: () => e.sprite.setVisible(false) }) });
    // smoke puff: soft balls billow out and up, grow and fade
    const smoke = this.add.particles(e.x, e.y - 22, "puff", {
      speed: { min: 18, max: 55 }, angle: { min: 180, max: 360 }, gravityY: -30,
      lifespan: { min: 550, max: 850 }, scale: { start: 0.7, end: 1.7 }, alpha: { start: 0.95, end: 0 },
      quantity: 9, emitting: false,
    }).setDepth(100.5);
    smoke.explode(9);
    this.time.delayedCall(950, () => smoke.destroy());
    const burst = this.add.particles(e.x, e.y - 26, "mote", {
      speed: { min: 50, max: 120 }, lifespan: 500, quantity: 16, scale: { start: 1.6, end: 0.4 },
      alpha: { start: 1, end: 0 }, tint: [0xe0565c, 0xbc3842, 0x68e0d8, 0xffffff], emitting: false,
    }).setDepth(101);
    burst.explode(16);
    this.time.delayedCall(700, () => burst.destroy());
  }

  updateEnemies(dt) {
    if (!this.enemies) return;
    const s = this.state, cam = this.cameras.main;
    const CHASE = 85, SHOT_SPEED = 170, SHOT_EVERY = 1.7;
    for (const e of this.enemies) {
      if (e.state === "dead") continue;
      const onScreen = e.x > cam.scrollX - 20 && e.x < cam.scrollX + VIEW_W + 20;
      const dx = s.x - e.x;
      if (e.state === "dormant") {
        e.sprite.setScale(1, 1 + Math.sin(this.time.now / 380 + e.home.x) * 0.02);       // sleepy breathing
        if (onScreen) {                                                                 // wakes when it comes on screen
          e.state = "alert"; e.t = 0.45;
          this.tweens.add({ targets: e.sprite, y: e.y - 8, duration: 120, yoyo: true, ease: "Quad.easeOut" });
          this.tweens.add({ targets: e.sprite, alpha: 0.4, duration: 60, yoyo: true, repeat: 2 });
        }
      } else if (e.state === "alert") {
        e.t -= dt; if (e.t <= 0) e.state = "active";
      } else {
        // chase along its own stretch of ground, stopping at the edges
        if (Math.abs(dx) > 6) {
          e.facing = Math.sign(dx);
          const nx = Phaser.Math.Clamp(e.x + e.facing * CHASE * dt, e.minX, e.maxX);
          const ny = this.findSurface(nx, e.y, 8, 10);
          if (ny !== null) { e.x = nx; e.y = ny; }
        }
        const moving = Math.abs(dx) > 6 && e.x > e.minX && e.x < e.maxX;
        if (moving && !e.sprite.anims.isPlaying) e.sprite.play("e_walk");
        if (!moving && e.sprite.anims.isPlaying) { e.sprite.anims.stop(); e.sprite.setFrame(0); }
        // shoot toward the dog (horizontal shots: jump to dodge)
        e.shootT -= dt;
        if (e.shootT <= 0 && onScreen && Math.abs(dx) < 420) {
          e.shootT = SHOT_EVERY;
          const p = { x: e.x + e.facing * 18, y: e.y - 26, vx: e.facing * SHOT_SPEED };
          p.img = this.add.image(p.x, p.y, "seed").setDepth(99);
          sfx(this, "sfx_shoot", 0.26, Phaser.Math.Between(-60, 60));
          this.projectiles.push(p);
          this.tweens.add({ targets: e.sprite, scaleX: 1.12, scaleY: 0.9, duration: 80, yoyo: true });   // recoil
        }
        e.sprite.setPosition(Math.round(e.x), Math.round(e.y)).setFlipX(e.facing > 0);
      }
      // lean with the slope under its feet (like the dog) so no foot hangs in the air
      const back = this.findSurface(e.x - 14, e.y, 16, 16), front = this.findSurface(e.x + 14, e.y, 16, 16);
      e.sprite.setRotation(back !== null && front !== null ? Phaser.Math.Clamp(Math.atan2(front - back, 28), -0.4, 0.4) : 0);
      // dog vs enemy: falling onto its head = stomp, anything else = touch (-1 life)
      const top = e.y - 50;
      const overlap = Math.abs(dx) < 16 + 17 && s.y > top && s.y - 30 < e.y - 6;
      if (overlap && e.state !== "dead") {
        if (s.vy > 0 && s.y - top < 16) {
          this.poofEnemy(e);
          s.vy = -260; s.grounded = false;                                              // small bounce
          this.squash();
        } else this.damage(2);
      }
    }
    // projectiles disappear when they hit anything
    for (const p of this.projectiles) {
      p.x += p.vx * dt;
      const col = this.runs[Math.round(p.x)];
      const hitWall = !col || col.some(([t, b]) => p.y >= t && p.y <= b);
      const offScreen = p.x < cam.scrollX - 30 || p.x > cam.scrollX + VIEW_W + 30;
      const hitDog = Math.abs(p.x - s.x) < 16 + 4 && p.y > s.y - 30 - 4 && p.y < s.y + 4;
      if (hitDog) this.damage(1);
      if (hitWall || offScreen || hitDog) { p.dead = true; p.img.destroy(); }
      else p.img.setPosition(Math.round(p.x), Math.round(p.y));
    }
    this.projectiles = this.projectiles.filter((p) => !p.dead);
  }



  // ---------- top-right HUD buttons + pause menu (Esc / P) ----------
  createPauseUI() {
    this.paused = false;
    if (SETTINGS.muted) this.sound.mute = true;
    const pb = this.add.image(VIEW_W - 8, 8, "icon_pause").setOrigin(1, 0).setScrollFactor(0).setDepth(300).setInteractive({ useHandCursor: true });
    const sb = this.add.image(VIEW_W - 28, 8, "icon_sound", this.sound.mute ? 1 : 0).setOrigin(1, 0).setScrollFactor(0).setDepth(300).setInteractive({ useHandCursor: true });
    const hover = (img) => { img.on("pointerover", () => img.setScale(1.15)); img.on("pointerout", () => img.setScale(1)); };
    hover(pb); hover(sb);
    pb.on("pointerdown", () => this.openPause());
    sb.on("pointerdown", () => {
      this.sound.mute = !this.sound.mute; SETTINGS.muted = this.sound.mute; saveSettings();
      sb.setFrame(this.sound.mute ? 1 : 0);
    });
    this.soundBtn = sb;
    // Esc / P open and close the pause menu
    this.onPauseKey = (e) => {
      if (e.repeat) return;
      if ((e.key === "Escape" || e.key === "p" || e.key === "P") && !this.paused && !this.won) { e.preventDefault(); this.openPause(); }
    };
    document.addEventListener("keydown", this.onPauseKey);
    this.events.once("shutdown", () => { document.removeEventListener("keydown", this.onPauseKey); this.closePause(true); });
  }

  openPause() {
    if (this.paused || this.won) return;
    this.paused = true;
    sfx(this, "sfx_click", 0.7);
    this.tweens.pauseAll(); this.time.paused = true;
    const root = document.getElementById("pause");
    const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt !== undefined) e.textContent = txt; return e; };
    let items = [], sel = 0, cursor;
    const select = (i) => {
      sel = (i + items.length) % items.length;
      items.forEach((it, j) => it.b.classList.toggle("sel", j === sel));
      const b = items[sel].b;
      cursor.style.left = `calc(${b.offsetLeft}px - 9cqh)`;
      cursor.style.top = `${b.offsetTop + b.offsetHeight / 2}px`;
      cursor.style.transform = "translateY(-50%)";
      cursor.classList.add("on");
    };
    const view = (build) => {
      root.innerHTML = ""; items = []; sel = 0;
      const inner = el("div", "inner"); root.appendChild(inner);
      cursor = el("img"); cursor.id = "pcursor"; cursor.src = A("assets/hd/cursor.png"); cursor.alt = ""; inner.appendChild(cursor);
      const add = (label, acts) => {
        const b = el("button", "mitem"); b.innerHTML = label; inner.appendChild(b);
        const it = { b, ...acts }; items.push(it);
        b.onmouseenter = () => select(items.indexOf(it));
        b.onclick = (e) => {
          select(items.indexOf(it));
          sfx(this, "sfx_click", 0.7);
          const a = e.target.closest(".arrow");
          if (a && a.dataset.dir === "-" && it.left) it.left(); else if (a && a.dataset.dir === "+" && it.right) it.right(); else if (it.action) it.action();
        };
        return it;
      };
      build(inner, add);
      requestAnimationFrame(() => select(0));
    };
    const mainView = () => view((inner, add) => {
      inner.appendChild(el("h2", null, "PAUSED"));
      add("RESUME", { action: () => this.closePause() });
      add("RESTART", { action: () => { this.closePause(); this.respawn(); } });
      add("SETTINGS", { action: settingsView });
      add("QUIT TO TITLE", { action: () => { this.closePause(); this.scene.start("title"); } });
      this.pauseBack = () => this.closePause();
    });
    const settingsView = () => view((inner, add) => {
      inner.appendChild(el("h2", null, "SETTINGS"));
      const vol = (label, key) => {
        const html = () => `${label} <span class="arrow" data-dir="-">&lt;</span>${String(SETTINGS[key]).padStart(3, " ")}%<span class="arrow" data-dir="+">&gt;</span>`;
        const set = (d) => {
          SETTINGS[key] = Phaser.Math.Clamp(SETTINGS[key] + d, 0, 100); it.b.innerHTML = html(); saveSettings();
          if (key === "music" && this.game.__music) this.game.__music.setVolume(musicVol());
          if (key === "sfx") sfx(this, "sfx_sparkle", 0.5);
        };
        const it = add(html(), { left: () => set(-10), right: () => set(10), action: () => set(SETTINGS[key] >= 100 ? -100 : 10) });
      };
      vol("MUSIC", "music"); vol("SOUND", "sfx");
      const fsLabel = () => `FULLSCREEN ${document.fullscreenElement ? "ON" : "OFF"}`;
      const fs = add(fsLabel(), { action: () => {
        const g = document.getElementById("game");
        const p = document.fullscreenElement ? document.exitFullscreen() : g.requestFullscreen && g.requestFullscreen();
        Promise.resolve(p).catch(() => {}).finally(() => setTimeout(() => { fs.b.textContent = fsLabel(); select(sel); }, 200));
      } });
      fs.left = fs.right = fs.action;
      add("BACK", { action: mainView });
      this.pauseBack = mainView;
    });
    this.onPauseNav = (e) => {
      const k = e.key;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " ", "Enter", "Escape", "w", "s", "W", "S", "p", "P"].includes(k)) e.preventDefault();
      if (e.repeat && (k === "Escape" || k === "p" || k === "P")) return;
      if (k === "ArrowUp" || k === "w" || k === "W") select(sel - 1);
      else if (k === "ArrowDown" || k === "s" || k === "S") select(sel + 1);
      else if (k === "ArrowLeft") items[sel].left && items[sel].left();
      else if (k === "ArrowRight") items[sel].right && items[sel].right();
      else if (k === "Enter" || k === " ") { sfx(this, "sfx_click", 0.7); items[sel].action && items[sel].action(); }
      else if (k === "Escape" || k === "p" || k === "P") { sfx(this, "sfx_click", 0.7); this.pauseBack(); }
    };
    setTimeout(() => this.paused && document.addEventListener("keydown", this.onPauseNav), 0);   // don't catch the key that opened it
    mainView();
    root.classList.add("show");
  }

  closePause(silent) {
    if (!this.paused) return;
    this.paused = false;
    document.removeEventListener("keydown", this.onPauseNav);
    document.getElementById("pause").classList.remove("show");
    if (!silent) { this.tweens.resumeAll(); this.time.paused = false; }
    const c = document.querySelector("#game canvas"); if (c) c.focus();
  }

  // ---------- goal: Ave's lychee in her blue flame (end of level 1) ----------
  createGoal() {
    const [gx, gy] = this.cache.json.get("level1").goal;
    this.won = false;
    this.goal = { x: gx, y: gy };
    this.goalGlow = this.add.image(gx, gy - 28, "glow").setDepth(96).setBlendMode(Phaser.BlendModes.SCREEN).setTint(0xb8e0f8).setScale(0.9);
    // Ave's flame, split into her 3 colour layers so each licks upward at its own rhythm
    this.goalFlame = ["outer", "mid", "core"].map((k, i) => this.add.image(gx, gy, `goal_flame_${k}`).setOrigin(0.5, 1).setDepth(97 + i * 0.1));
    // lychee centred on the flame's round body (offset measured from the art: 3px left, 7px down)
    this.goalOff = { x: -3, y: 7 };
    this.goalLychee = this.add.image(gx + this.goalOff.x, gy + this.goalOff.y, "goal_lychee").setOrigin(0.5, 1).setDepth(97.5);
    // little embers rising off the tips
    this.goalEmbers = this.add.particles(gx, gy - 40, "mote", {
      x: { min: -12, max: 12 }, speedY: { min: -46, max: -24 }, speedX: { min: -6, max: 6 },
      lifespan: { min: 700, max: 1300 }, scale: { min: 0.5, max: 1 }, alpha: { values: [0, 1, 0] },
      tint: [0xb8e0f8, 0x88b8e8, 0xa6e4dc, 0xffffff], frequency: 140, blendMode: Phaser.BlendModes.SCREEN,
    }).setDepth(97.6);
  }

  // animated flame: flickers from its base (stretch/squash, sway, brightness), lychee bobs
  animateGoal(t) {
    if (!this.goalFlame || this.won) return;
    // each layer licks upward at its own irregular rhythm: inner layers faster and taller, like real fire
    const wave = (a, b, c, ph) => Math.sin(t * a + ph) * 0.5 + Math.sin(t * b + ph * 1.7) * 0.3 + Math.sin(t * c + ph * 0.6) * 0.2;
    const L = [
      { f: wave(5.1, 8.7, 2.3, 0.0), sx: 0.035, sy: 0.07, rot: 0.04, sway: 2.1 },
      { f: wave(7.9, 12.3, 3.7, 1.9), sx: 0.06, sy: 0.14, rot: 0.07, sway: 3.4 },
      { f: wave(10.7, 15.1, 4.9, 3.3), sx: 0.08, sy: 0.2, rot: 0.09, sway: 4.6 },
    ];
    this.goalFlame.forEach((img, i) => {
      const l = L[i];
      img.setScale(1 - l.f * l.sx, 1 + l.f * l.sy).setRotation(Math.sin(t * l.sway + i) * l.rot);
    });
    this.goalGlow.setAlpha(0.3 + 0.18 * (L[0].f + 1) / 2);
    this.goalLychee.y = Math.round(this.goal.y + this.goalOff.y - Math.sin(t * 2.2) * 2);
  }

  winLevel() {
    this.won = true;
    const s = this.state; s.vx = 0;
    for (const p of this.projectiles || []) p.img.destroy();
    this.projectiles = [];
    // lychee lifts out of the flame, sparkles burst, flame flares and fades
    this.tweens.add({ targets: this.goalLychee, y: this.goal.y + this.goalOff.y - 46, duration: 650, ease: "Back.easeOut" });
    this.tweens.add({ targets: this.goalLychee, scale: 1.25, duration: 650, ease: "Sine.easeOut" });
    this.tweens.add({ targets: [...this.goalFlame, this.goalGlow], scaleY: 1.35, alpha: 0, duration: 900, ease: "Quad.easeIn" });
    this.goalEmbers.stop();
    const burst = this.add.particles(this.goal.x, this.goal.y - 50, "mote", {
      speed: { min: 40, max: 130 }, lifespan: 900, quantity: 28, scale: { start: 1.8, end: 0.3 },
      alpha: { start: 1, end: 0 }, tint: [0xffffff, 0xf2a5b4, 0xb8e0f8, 0x68e0d8], emitting: false, blendMode: Phaser.BlendModes.SCREEN,
    }).setDepth(120);
    this.time.delayedCall(250, () => burst.explode(28));
    // then fade to off-white and show the end screen
    this.time.delayedCall(1700, () => {
      const w = document.getElementById("whiteout");
      w.classList.add("on");
      setTimeout(() => { this.scene.start("menu", { mode: "end", back: "title" }); setTimeout(() => w.classList.remove("on"), 80); }, 480);
    });
  }

  // ---------- sparkles (collectible currency, Ave's art) ----------
  createSparkles() {
    // positions precomputed by tools/place_sparkles.py: only spots the dog can reach
    const data = this.cache.json.get("level1");
    this.sparkles = [];
    let seed = 5, id = 0;
    const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const [gx, gy] = data.goal || [-999, -999];
    for (const [x, y] of data.sparkles) {
      const key = `s${id++}`;
      if (Math.abs(x - gx) < 44 && Math.abs(y - (gy - 30)) < 60) continue;   // keep the goal's flame clear
      if (COLLECTED.has(key)) continue;
      const rings = this.add.image(x, y, "sparkle_rings").setDepth(95);
      const star = this.add.image(x, y, "sparkle_star").setDepth(96);
      this.tweens.add({ targets: star, alpha: { from: 1, to: 0.55 }, duration: 800 + rand() * 700, yoyo: true, repeat: -1, ease: "Sine.easeInOut", delay: rand() * 1000 });
      this.sparkles.push({ key, x, y, rings, star, phase: rand() * 6.28 });
    }
    this.sparkleTotal = id;
  }

  collectSparkle(sp) {
    sfx(this, "sfx_sparkle", 0.65, Phaser.Math.Between(-60, 80));  // a bit quieter (Ave); tiny pitch variety so repeats don't grate
    COLLECTED.add(sp.key);
    sp.collected = true;
    for (const img of [sp.rings, sp.star]) {
      this.tweens.killTweensOf(img);
      this.tweens.add({ targets: img, scale: 1.7, alpha: 0, duration: 220, ease: "Quad.easeOut", onComplete: () => img.destroy() });
    }
    this.add.particles(sp.x, sp.y, "mote", {
      speed: { min: 30, max: 70 }, lifespan: 450, quantity: 8, alpha: { start: 1, end: 0 }, tint: 0xffe4e8,
      emitting: false, blendMode: Phaser.BlendModes.SCREEN,
    }).setDepth(97).explode(8);
    this.updateHUD(true);
  }

  // ---------- HUD (bottom-left sparkle counter) ----------
  createHUD() {
    // top-left: 3 white hearts (full / half / empty), lives tracked in halves
    this.lives = LIVES * 2;
    this.hearts = [0, 1, 2].map((i) => this.add.image(8 + i * 18, 8, "hearts", 0).setOrigin(0, 0).setScrollFactor(0).setDepth(300));
    this.hudIcon = this.add.image(8, VIEW_H - 8, "sparkle_icon").setOrigin(0, 1).setScrollFactor(0).setDepth(300);
    this.hudText = this.add.text(34, VIEW_H - 19, "", {
      fontFamily: "Silkscreen, monospace", fontSize: "16px", color: "#fff4f2", stroke: "#2b1416", strokeThickness: 4,
    }).setOrigin(0, 0.5).setScrollFactor(0).setDepth(300);
    this.updateHUD(false);
    this.updateHearts();
  }

  updateHearts(hitIndex) {
    this.hearts.forEach((h, i) => {
      const halves = Phaser.Math.Clamp(this.lives - i * 2, 0, 2);
      h.setFrame(halves === 2 ? 0 : halves === 1 ? 1 : 2);
    });
    if (hitIndex !== undefined && this.hearts[hitIndex]) {      // shake the heart that just drained
      const h = this.hearts[hitIndex], x0 = 8 + hitIndex * 18;
      this.tweens.killTweensOf(h); h.x = x0;
      this.tweens.add({ targets: h, x: { from: x0 - 2, to: x0 + 2 }, duration: 45, yoyo: true, repeat: 3, onComplete: () => (h.x = x0) });
    }
  }

  // amount in halves: projectile = 1 (half a life), touching an enemy = 2 (a full life)
  damage(amount) {
    if (this.invincible > 0 || this.lives <= 0) return;   // already blinking, or already on the way back to spawn
    const before = this.lives;
    this.lives = Math.max(0, this.lives - amount);
    sfx(this, "sfx_hurt", amount >= 2 ? 0.55 : 0.42);
    this.updateHearts(Math.floor((before - 1) / 2));
    if (this.lives === 0) { this.time.delayedCall(250, () => this.respawn()); return; }
    this.invincible = 1;                                           // ~1s of blinking invincibility
    this.cameras.main.shake(amount >= 2 ? 160 : 90, amount >= 2 ? 0.006 : 0.003);
  }

  updateHUD(bump) {
    this.hudText.setText(`x${COLLECTED.size}`);
    if (bump) {
      this.tweens.killTweensOf([this.hudText, this.hudIcon]);
      this.hudText.setScale(1.35); this.hudIcon.setScale(1.2);
      this.tweens.add({ targets: [this.hudText, this.hudIcon], scale: 1, duration: 220, ease: "Back.easeOut" });
    }
  }

  updateLighting() {
    const L = LIGHTING, s = L.strength;
    for (const b of this.beams) { b.setVisible(L.beams && s > 0); b.setAlpha(Math.min(1, b.pulse.v * s)); }
    this.dogGlow.setVisible(L.glow && s > 0).setAlpha(Math.min(1, 0.35 * s))
      .setPosition(this.dog.x, this.dog.y - 14);
    this.motes.setVisible(L.motes && s > 0);
    this.vignette.setVisible(L.vignette && s > 0).setAlpha(Math.min(1, 0.85 * s));
  }

  applyRendered() {
    for (const img of this.layerImages)
      img.setTexture(`${renderedOn ? "p_" : ""}${img.layerName}_${img.chunk}`);
  }

  applyParallax() {
    for (const img of this.layerImages)
      img.setScrollFactor(parallaxOn ? PARALLAX[img.layerName] : 1, 1);
  }

  // ---------- collision helpers ----------
  // surface (top edge) near x closest to footY within [footY - up, footY + down]
  findSurface(x, footY, up, down) {
    let best = null;
    const x0 = Math.max(0, Math.round(x) - FOOT_HALF), x1 = Math.min(this.levelW - 1, Math.round(x) + FOOT_HALF);
    for (let cx = x0; cx <= x1; cx++) {
      for (const s of this.surfaces[cx]) {
        if (s >= footY - up && s <= footY + down) {
          const d = Math.abs(s - footY), bd = best === null ? Infinity : Math.abs(best - footY);
          if (d < bd || (d === bd && s < best)) best = s;
        }
      }
    }
    return best;
  }

  // brown shape occupying the dog's foot level in this column (a slope too steep to step)
  solidAtFoot(cx, footY) {
    cx = Math.round(cx);
    if (cx < 0 || cx >= this.levelW) return null;
    for (const [t, b] of this.runs[cx]) if (t < footY - CLIMB && b >= footY - 2) return [t, b];
    return null;
  }

  // code animation on Ave's sprite: trot frames, 1px bounce, breathing, tail wag, jump tilt
  animateDog(t, dir) {
    const s = this.state, body = this.dogBody, tail = this.dogTail;
    const walking = s.grounded && Math.abs(s.vx) > 15;
    if (walking) {
      if (body.anims.currentAnim?.key !== "walk" || !body.anims.isPlaying) body.play("walk");
      body.anims.timeScale = Math.max(0.5, Math.abs(s.vx) / 110);
    } else if (body.anims.isPlaying) { body.stop(); body.setFrame(0); }
    let bob = 0, breathe = 1, tilt = 0, wag;
    // lean with the slope under the dog so it never looks like it's hovering
    if (s.grounded) {
      const back = this.findSurface(s.x - 14, s.y, 16, 16), front = this.findSurface(s.x + 14, s.y, 16, 16);
      if (back !== null && front !== null) tilt = Phaser.Math.Clamp(Math.atan2(front - back, 28), -0.45, 0.45); // world angle
    }
    this.slopeTilt = Phaser.Math.Linear(this.slopeTilt || 0, tilt, 0.25);
    tilt = this.slopeTilt;
    if (walking) {
      bob = -Math.round(Math.abs(Math.sin(t * 11 * Math.abs(s.vx) / 110)));   // 1px trot bounce
      wag = Math.sin(t * 14) * 0.45;
    } else if (s.grounded) {
      breathe = 1 + Math.sin(t * 2.6) * 0.025;                                  // idle breathing
      wag = Math.sin(t * 5) * 0.28;
    } else {
      tilt = (s.vy < 0 ? -0.09 : Phaser.Math.Clamp(s.vy / 900, 0, 0.12)) * s.facing; // nose up rising, down falling
      this.slopeTilt = tilt;
      wag = -0.35 + Math.sin(t * 9) * 0.1;                                       // tail up in the air
    }
    body.y = bob; tail.y = -18 + bob;
    // shadow sits on the ground below and fades as the dog rises
    const ground = s.grounded ? s.y : this.findSurface(s.x, s.y, 0, 140);
    if (ground === null) this.dogShadow.setVisible(false);
    else {
      const k = 1 - Phaser.Math.Clamp((ground - s.y) / 120, 0, 1);
      this.dogShadow.setVisible(true).setPosition(Math.round(s.x), ground).setAlpha(k).setScale(0.6 + 0.4 * k, 1);
    }
    tail.setRotation(wag);
    this.dog.setPosition(Math.round(s.x), Math.round(s.y))
      .setScale(this.dogScale.x * s.facing, this.dogScale.y * breathe)
      .setRotation(tilt);
  }

  respawn(instant) {
    const s = this.state;
    const col = this.surfaces[SPAWN_X];
    s.x = SPAWN_X; s.y = col.length ? col[0] : 300;
    s.vx = 0; s.vy = 0; s.grounded = true; s.coyote = 0; s.buffer = 0; s.facing = 1;
    this.dogScale.x = 1; this.dogScale.y = 1;
    this.invincible = 0;
    if (this.hearts) { this.lives = LIVES * 2; this.updateHearts(); }
    const cam = this.cameras.main;                          // snap the camera home so enemies on the way don't wake
    cam.scrollX = Phaser.Math.Clamp(s.x - VIEW_W / 2, 0, (this.levelW || VIEW_W) - VIEW_W);
    this.resetEnemies();                                    // enemies come back on restart (02)
    this.dog.setPosition(s.x, s.y);
    if (!instant) this.cameras.main.flash(250, 240, 230, 236);
  }

  squash() {
    this.tweens.killTweensOf(this.dogScale);
    this.dogScale.x = 1.15; this.dogScale.y = 0.82;
    this.tweens.add({ targets: this.dogScale, x: 1, y: 1, duration: 150, ease: "Quad.easeOut" });
  }

  land(y) {
    const s = this.state;
    if ((s.airT || 0) > 0.14) sfx(this, "sfx_land", 0.55, Phaser.Math.Between(-80, 40));
    s.airT = 0;
    s.y = y; s.vy = 0; s.grounded = true; this.squash();
  }

  update(time, deltaMs) {
    if (this.paused) return;                            // everything holds still behind the pause menu
    const dt = Math.min(deltaMs / 1000, 1 / 30);
    this.animateGoal(time / 1000);
    if (this.won) {                                     // level finished: dog just stands happily
      this.state.vx = 0;
      this.animateDog(time / 1000, 0);
      this.updateLighting();
      return;
    }
    const s = this.state, k = this.keys, T = TUNING;

    // horizontal speed
    const dir = (k.right.isDown ? 1 : 0) - (k.left.isDown ? 1 : 0);
    if (dir) s.facing = dir;
    const target = dir * T.walkSpeed;
    const a = T.accel * (s.grounded ? 1 : T.airControl) * dt;
    if (s.vx < target) s.vx = Math.min(target, s.vx + a);
    else if (s.vx > target) s.vx = Math.max(target, s.vx - a);

    // timers + jump
    s.buffer = Math.max(0, s.buffer - dt);
    s.coyote = s.grounded ? COYOTE : Math.max(0, s.coyote - dt);
    if (s.buffer > 0 && s.coyote > 0) {
      s.vy = -T.jumpStrength; s.grounded = false; s.coyote = 0; s.buffer = 0;
      sfx(this, "sfx_jump", 0.32, Phaser.Math.Between(-40, 40));
    }

    // move horizontally in 1px steps so the dog follows every bump of a branch
    let dx = s.vx * dt;
    const step = Math.sign(dx);
    s.subX = (s.subX || 0) + dx;
    while (Math.abs(s.subX) >= 1) {
      s.subX -= step;
      const nx = Phaser.Math.Clamp(s.x + step, 10, this.levelW - 10);
      if (s.grounded) {
        const surf = this.findSurface(nx, s.y, CLIMB, STEP_DOWN);
        if (surf !== null) { s.x = nx; s.y = surf; continue; }
        if (this.solidAtFoot(nx + step * 4, s.y)) {
          // steep rise: climb it if its top is within reach, otherwise it's a wall
          const run = this.solidAtFoot(nx + step * 4, s.y);
          if (s.y - run[0] <= 10) { s.x = nx; s.y = run[0]; continue; }
          s.vx = 0; s.subX = 0; break;
        }
        s.x = nx; s.grounded = false; s.vy = Math.max(s.vy, 0); // walked off an edge
      } else {
        s.x = nx;
      }
    }

    // vertical (airborne)
    s.airT = s.grounded ? 0 : (s.airT || 0) + dt;
    if (!s.grounded) {
      s.vy = Math.min(s.vy + T.gravity * dt, T.maxFall);
      const newY = s.y + s.vy * dt;
      if (s.vy >= 0) {
        const surf = this.findSurface(s.x, s.y, 1, newY - s.y);
        if (surf !== null) this.land(surf);
        else {
          s.y = newY;
          // feet ended up just inside a branch (e.g. jumped into its side): pop onto its top
          const run = this.solidAtFoot(s.x, s.y + CLIMB + 1);
          if (run && s.y - run[0] <= POP_UP && s.y >= run[0]) this.land(run[0]);
        }
      } else s.y = newY;
    }

    // pit: fell below the screen
    if (s.y > VIEW_H + 40) this.respawn();

    this.updateEnemies(dt);
    if (this.goal && Math.abs(s.x - this.goal.x) < 16 + 18 && s.y > this.goal.y - 66 && s.y - 30 < this.goal.y) this.winLevel();
    this.animateDog(time / 1000, dir);
    if (this.invincible > 0) {
      this.invincible -= dt;
      this.dog.setAlpha(this.invincible > 0 && Math.floor(this.invincible * 12) % 2 ? 0.35 : 1);
    }
    this.updateLighting();
    const tt = time / 1000;
    for (const t of this.twinkles) t.y = Math.round(t.baseY + Math.sin(tt * 0.9 + t.bobPhase) * 2);
    for (const sp of this.sparkles) {
      if (sp.collected) continue;
      const y = Math.round(sp.y + Math.sin(tt * 2.2 + sp.phase) * 2);
      sp.rings.y = y; sp.star.y = y;
      // dog's body box: ~36 wide, ~30 tall above its feet
      if (Math.abs(sp.x - s.x) < 18 + 9 && sp.y > s.y - 30 - 9 && sp.y < s.y + 9) this.collectSparkle(sp);
    }
  }
}

new Phaser.Game({
  type: Phaser.AUTO,
  parent: "game",
  width: VIEW_W,
  height: VIEW_H,
  pixelArt: true,
  backgroundColor: "#efe6ea",
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  scene: [Intro, Title, Menu, Level],
});

// ---------- tuning panel ----------
(function buildPanel() {
  const panel = document.getElementById("panel");
  const focusGame = () => { const c = document.querySelector("#game canvas"); if (c) { c.setAttribute("tabindex", "0"); c.focus(); } };
  const addSlider = (obj, key, label, min, max, step) => {
    const row = document.createElement("div"); row.className = "row";
    row.innerHTML = `<label>${label} <b>${obj[key]}</b></label>
      <input type="range" min="${min}" max="${max}" step="${step}" value="${obj[key]}">`;
    const input = row.querySelector("input");
    input.addEventListener("input", () => { obj[key] = parseFloat(input.value); row.querySelector("b").textContent = input.value; });
    input.addEventListener("change", focusGame);
    panel.appendChild(row);
  };
  for (const [key, label, min, max, step] of SLIDERS) addSlider(TUNING, key, label, min, max, step);
  addSlider(LIGHTING, "strength", "Light strength", 0, 2, 0.05);

  const btns = document.createElement("div"); btns.className = "btns";
  const toggles = [["beams", "Light beams"], ["glow", "Dog glow"], ["motes", "Floating motes"], ["vignette", "Vignette"]];
  btns.innerHTML = toggles.map(([k, l]) => `<button data-light="${k}" class="${LIGHTING[k] ? "on" : ""}">${l}: ${LIGHTING[k] ? "on" : "off"}</button>`).join("") +
    `<button id="rend" class="on">Rendered: on</button>
    <button id="par" class="on">Sky drift: on</button>
    <button id="spawn">Back to spawn (R)</button>
    <button id="intro">Replay intro</button>
    <button id="toTitle">Title screen</button>
    <button id="resetSparkles">Reset sparkles</button>
    <button id="hitHalf">Test hit: projectile (½)</button>
    <button id="hitFull">Test hit: enemy (1)</button>
    <button id="copy">Copy settings</button><span id="copied"></span>`;
  panel.appendChild(btns);
  btns.querySelectorAll("[data-light]").forEach((el) => {
    const label = toggles.find(([k]) => k === el.dataset.light)[1];
    el.onclick = () => {
      const k = el.dataset.light; LIGHTING[k] = !LIGHTING[k];
      el.textContent = `${label}: ${LIGHTING[k] ? "on" : "off"}`; el.classList.toggle("on", LIGHTING[k]); focusGame();
    };
  });
  btns.querySelector("#par").onclick = (e) => {
    parallaxOn = !parallaxOn;
    e.target.textContent = `Sky drift: ${parallaxOn ? "on" : "off"}`;
    e.target.classList.toggle("on", parallaxOn);
    window.__game && window.__game.applyParallax();
    focusGame();
  };
  btns.querySelector("#rend").onclick = (e) => {
    renderedOn = !renderedOn;
    e.target.textContent = `Rendered: ${renderedOn ? "on" : "off"}`;
    e.target.classList.toggle("on", renderedOn);
    window.__game && window.__game.applyRendered();
    focusGame();
  };
  btns.querySelector("#intro").onclick = () => {
    const g = window.__game; if (!g) return;
    g.scene.start("intro"); focusGame();
  };
  btns.querySelector("#hitHalf").onclick = () => { window.__game && window.__game.damage(1); focusGame(); };
  btns.querySelector("#hitFull").onclick = () => { window.__game && window.__game.damage(2); focusGame(); };
  btns.querySelector("#toTitle").onclick = () => {
    const g = window.__game; if (g) g.scene.start("title"); focusGame();
  };
  btns.querySelector("#resetSparkles").onclick = () => {
    COLLECTED.clear(); const g = window.__game; if (g) g.scene.restart(); focusGame();
  };
  btns.querySelector("#spawn").onclick = () => { window.__game && window.__game.respawn(); focusGame(); };
  btns.querySelector("#copy").onclick = async () => {
    const text = "Che Ultimate feel settings: " + JSON.stringify({ ...TUNING, lighting: LIGHTING, skyDrift: parallaxOn, rendered: renderedOn });
    const c = document.getElementById("copied");
    try { await navigator.clipboard.writeText(text); c.textContent = "Copied, paste it to Claude"; }
    catch (_) {
      let box = document.getElementById("settingsBox");
      if (!box) {
        box = document.createElement("textarea"); box.id = "settingsBox"; box.readOnly = true;
        box.style.cssText = "grid-column:1/-1;width:100%;height:52px;background:#1e1b22;color:#efe7ee;border:1px solid #4b4455;border-radius:5px;font:12px ui-monospace,monospace;padding:6px";
        panel.appendChild(box);
      }
      box.value = text; box.select();
      c.textContent = "Select the text below and copy it";
    }
    c.style.opacity = 1; setTimeout(() => c.style.opacity = 0, 2500);
    focusGame();
  };
})();
