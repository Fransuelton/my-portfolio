/**
 * Site-wide motion, driven by GSAP + ScrollTrigger.
 *
 * Markup opts in through data attributes, so sections stay plain .astro:
 *   [data-hero]          hero root (entrance timeline + scroll parallax)
 *   [data-hero-prompt]   "› fransuelton.dev" — typed in
 *   [data-hero-name]     h1 — chars rise out of a word mask
 *   [data-hero-item]     role / tagline / CTAs — fade up, staggered
 *   [data-hero-content]  wrapper that drifts up as the hero scrolls away
 *   [data-dot-field]     canvas dot grid that reacts to the pointer (fine pointers only)
 *   [data-brand-cursor]  the logo's block cursor — hops between [data-cursor-slot]s
 *   [data-showcase]      projects: sticky terminal window synced to the list
 *   [data-scramble]      section label — scrambles into place
 *   [data-split]         heading — lines rise out of a mask
 *   .reveal              generic block — fades up when it enters
 *   [data-stagger]       group whose children enter in a short cascade ("sm" = subtler)
 *   [data-clip]          image frame — clip-path reveal from the bottom
 *   [data-odometer]      stat — digits roll into place like a mechanical counter
 *   [data-marquee]       stack band — loops, speeds up / skews with scroll velocity
 *   [data-wordmark]      footer wordmark — rises as the curtain footer is revealed
 *   [data-magnetic]      CTA — leans toward the pointer (fine pointers only)
 *
 * Decorative motion runs inside gsap.matchMedia() and is skipped entirely
 * with prefers-reduced-motion. The brand cursor and the showcase still
 * *work* in that mode — they just change state instantly instead of moving.
 */
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";
import { Flip } from "gsap/Flip";

gsap.registerPlugin(ScrollTrigger, SplitText, ScrambleTextPlugin, Flip);

/** Strong ease-out: instant response, long soft landing. Used for every entrance. */
const EASE = "expo.out";

type Cleanup = () => void;

export function initMotion() {
  const mm = gsap.matchMedia();

  mm.add(
    {
      motion: "(prefers-reduced-motion: no-preference)",
      fine: "(hover: hover) and (pointer: fine)",
    },
    (ctx) => {
      const { motion, fine } = ctx.conditions ?? {};
      if (!motion) return;

      // Non-GSAP side effects (listeners, text we rewrote) that the context
      // can't revert on its own. Run when the media query stops matching.
      const cleanups: Cleanup[] = [];

      // Created top-to-bottom, so ScrollTrigger refreshes in page order.
      hero(cleanups);
      marquee();
      labels();
      headings();
      reveals();
      staggers();
      clips();
      odometers(cleanups);
      footerReveal();

      if (fine) {
        dotField(cleanups);
        magnetic(cleanups);
      }

      return () => cleanups.forEach((fn) => fn());
    },
  );

  // Functional pieces: listed with both motion conditions so the callback
  // runs either way — `motion` only decides whether state changes animate.
  mm.add(
    {
      motion: "(prefers-reduced-motion: no-preference)",
      reduce: "(prefers-reduced-motion: reduce)",
      lg: "(min-width: 1024px)",
    },
    (ctx) => {
      const { motion = false, lg = false } = ctx.conditions ?? {};
      const cleanups = [brandCursor(motion), lg ? showcase(motion) : undefined];
      return () => cleanups.forEach((fn) => fn?.());
    },
  );

  // Starting states are applied — safe to show the page.
  document.documentElement.classList.remove("motion-pending");
}

/* ── Hero ─────────────────────────────────────────────────── */

function hero(cleanups: Cleanup[]) {
  const root = document.querySelector<HTMLElement>("[data-hero]");
  if (!root) return;

  const prompt = root.querySelector<HTMLElement>("[data-hero-prompt]");
  const name = root.querySelector<HTMLElement>("[data-hero-name]");
  const items = root.querySelectorAll<HTMLElement>("[data-hero-item]");

  const tl = gsap.timeline({ defaults: { ease: EASE }, delay: 0.1 });

  // 1. The prompt types itself, like a terminal coming up.
  if (prompt) {
    const full = (prompt.textContent ?? "").trim();
    const typed = { n: 0 };
    prompt.textContent = "";
    cleanups.push(() => (prompt.textContent = full));

    tl.to(
      typed,
      {
        n: full.length,
        duration: full.length * 0.035,
        ease: "none",
        onUpdate: () => {
          prompt.textContent = full.slice(0, Math.floor(typed.n));
        },
      },
      0,
    );
  }

  // 2. Name: each char rises out of its word's mask, overlapping the typing.
  if (name) {
    const split = SplitText.create(name, { type: "words,chars", mask: "words" });
    // Give the masks room so ascenders/descenders aren't clipped at leading 0.95.
    gsap.set(split.masks, { paddingBottom: "0.12em", marginBottom: "-0.12em" });
    // Starts right away when there's no prompt to type first.
    tl.from(split.chars, { yPercent: 115, duration: 1.1, stagger: 0.028 }, prompt ? 0.3 : 0.05);
  }

  // 3. Role, tagline, CTAs, meta bar — non-uniform gaps read as one
  //    gesture, not a metronome.
  const shift = prompt ? 0 : -0.2;
  const at = [0.7, 0.8, 0.95, 1.2];
  items.forEach((el, i) => {
    tl.from(el, { autoAlpha: 0, y: 16, duration: 0.9 }, (at[i] ?? 1.2 + (i - 3) * 0.1) + shift);
  });

  // 4. Leaving the hero: content drifts up and dims, the dot grid lags behind.
  const content = root.querySelector("[data-hero-content]");
  const bg = root.querySelector(".hero-bg");
  gsap
    .timeline({
      scrollTrigger: { trigger: root, start: "top top", end: "bottom top", scrub: true },
      defaults: { ease: "none" },
    })
    .to(content, { yPercent: -14, opacity: 0.2 }, 0)
    .to(bg, { yPercent: 18 }, 0)
    // The two name lines drift apart — "Francisco" slides right.
    .to(root.querySelectorAll("[data-name-line]"), { xPercent: (i) => (i === 0 ? -4 : 7) }, 0);
}

/* ── Stack marquee ────────────────────────────────────────── */

/**
 * Infinite loop (the track holds two identical copies, so moving it -50%
 * lands exactly where it started). Scrolling pushes it: it speeds up in the
 * scroll direction and leans into it, then eases back to its idle drift.
 */
function marquee() {
  gsap.utils.toArray<HTMLElement>("[data-marquee]").forEach((band) => {
    const track = band.querySelector<HTMLElement>("[data-marquee-track]");
    if (!track) return;

    const loop = gsap.to(track, { xPercent: -50, duration: 38, ease: "none", repeat: -1 });
    const skewTo = gsap.quickTo(track, "skewX", { duration: 0.5, ease: "power3" });
    let dir = 1;

    const settle = () => {
      skewTo(0);
      gsap.to(loop, { timeScale: dir, duration: 1.2, ease: "power2.out", overwrite: true });
    };

    ScrollTrigger.create({
      trigger: band,
      start: "top bottom",
      end: "bottom top",
      // Don't burn frames while it's off-screen.
      onToggle: (self) => loop.paused(!self.isActive),
      onUpdate: (self) => {
        const v = self.getVelocity();
        dir = self.direction;
        const boost = gsap.utils.clamp(1, 7, 1 + Math.abs(v) / 350);
        gsap.to(loop, { timeScale: boost * dir, duration: 0.25, ease: "power2.out", overwrite: true });
        skewTo(gsap.utils.clamp(-7, 7, v / -280));
      },
    });

    ScrollTrigger.addEventListener("scrollEnd", settle);
  });
}

/**
 * Live dot grid: the same 24px grid the CSS draws, but on a canvas so each
 * dot can react — dots near the pointer light up in the accent colour and
 * part slightly, like phosphor waking up under the cursor. The loop only
 * runs while the pointer is over the hero (or the effect is easing out).
 */
function dotField(cleanups: Cleanup[]) {
  const root = document.querySelector<HTMLElement>("[data-hero]");
  const bg = root?.querySelector<HTMLElement>(".hero-bg");
  const canvas = bg?.querySelector<HTMLCanvasElement>("canvas[data-dot-field]");
  const ctx = canvas?.getContext("2d");
  if (!root || !bg || !canvas || !ctx) return;

  const GAP = 24; // must match .hero-bg background-size
  const RADIUS = 160; // px of influence around the pointer
  const PUSH = 9; // max outward displacement, px

  let w = 0;
  let h = 0;
  let dotColor = "";
  let accent = "";
  const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
  let strength = 0; // 0..1 — fades the whole effect in/out on enter/leave
  let hovering = false;
  let running = false;

  const readColors = () => {
    const cs = getComputedStyle(document.documentElement);
    dotColor = cs.getPropertyValue("--dot-color").trim();
    accent = cs.getPropertyValue("--accent").trim();
  };

  const draw = () => {
    ctx.clearRect(0, 0, w, h);
    const r2 = RADIUS * RADIUS;
    const lit: Array<[number, number, number]> = [];

    // Pass 1: every dot in the neutral colour (displaced if near the pointer).
    ctx.fillStyle = dotColor;
    ctx.beginPath();
    for (let y = GAP / 2; y < h; y += GAP) {
      for (let x = GAP / 2; x < w; x += GAP) {
        let px = x;
        let py = y;
        if (strength > 0) {
          const dx = x - pointer.x;
          const dy = y - pointer.y;
          const d2 = dx * dx + dy * dy;
          if (d2 < r2) {
            const d = Math.sqrt(d2) || 1;
            const f = (1 - d / RADIUS) * strength;
            const push = f * f * PUSH;
            px += (dx / d) * push;
            py += (dy / d) * push;
            lit.push([px, py, f]);
          }
        }
        ctx.moveTo(px + 1, py);
        ctx.arc(px, py, 1, 0, Math.PI * 2);
      }
    }
    ctx.fill();

    // Pass 2: accent overlay — alpha and size grow toward the pointer, so the
    // edge of the effect blends seamlessly into the plain grid (f → 0).
    ctx.fillStyle = accent;
    for (const [x, y, f] of lit) {
      ctx.globalAlpha = f;
      ctx.beginPath();
      ctx.arc(x, y, 1 + f * 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const tick = () => {
    // Frame-rate independent easing: the light trails the pointer a little.
    const ratio = gsap.ticker.deltaRatio();
    const follow = 1 - Math.pow(1 - 0.2, ratio);
    const fade = 1 - Math.pow(1 - 0.08, ratio);
    pointer.x += (pointer.tx - pointer.x) * follow;
    pointer.y += (pointer.ty - pointer.y) * follow;
    strength += ((hovering ? 1 : 0) - strength) * fade;

    if (!hovering && strength < 0.01) {
      strength = 0;
      draw();
      running = false;
      gsap.ticker.remove(tick);
      return;
    }
    draw();
  };

  const start = () => {
    if (running) return;
    running = true;
    gsap.ticker.add(tick);
  };

  const onMove = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    pointer.tx = e.clientX - r.left;
    pointer.ty = e.clientY - r.top;
    if (strength === 0) {
      // Entering: start the light where the pointer is, not where it left.
      pointer.x = pointer.tx;
      pointer.y = pointer.ty;
    }
    hovering = true;
    start();
  };
  const onLeave = () => {
    hovering = false;
    start();
  };

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = bg.clientWidth;
    h = bg.clientHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  };

  // Theme switch → re-read the colour tokens and repaint.
  const themeObserver = new MutationObserver(() => {
    readColors();
    draw();
  });
  const sizeObserver = new ResizeObserver(resize);

  readColors();
  resize();
  bg.classList.add("is-live"); // canvas is painted — hide the CSS grid
  sizeObserver.observe(bg);
  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  root.addEventListener("pointermove", onMove, { passive: true });
  root.addEventListener("pointerleave", onLeave);

  cleanups.push(() => {
    gsap.ticker.remove(tick);
    sizeObserver.disconnect();
    themeObserver.disconnect();
    root.removeEventListener("pointermove", onMove);
    root.removeEventListener("pointerleave", onLeave);
    ctx.clearRect(0, 0, w, h);
    bg.classList.remove("is-live");
  });
}

/* ── Brand cursor ─────────────────────────────────────────── */

/**
 * The block cursor from the logo starts at the end of the hero role line and
 * hops to the label of whichever section is in the middle of the viewport —
 * the brand literally points at what you're reading. Flip records where it
 * is, we re-parent it, and Flip animates the jump (size included, since the
 * label slot renders it at a different font size).
 */
function brandCursor(animate: boolean): Cleanup | undefined {
  const cursor = document.querySelector<HTMLElement>("[data-brand-cursor]");
  const home = cursor?.parentElement;
  if (!cursor || !home) return;

  let flight: gsap.core.Timeline | null = null;
  // Moves during the first refresh (e.g. reload mid-page) happen instantly —
  // no flying in from the hero on page load.
  let ready = false;

  const moveTo = (slot: HTMLElement) => {
    if (cursor.parentElement === slot) return;

    if (!animate || !ready) {
      flight?.progress(1);
      slot.appendChild(cursor);
      return;
    }

    // Capture first (mid-flight positions included), then finish the old
    // flight so its inline styles are cleaned up before re-parenting.
    const state = Flip.getState(cursor);
    flight?.progress(1);
    slot.appendChild(cursor);
    cursor.classList.add("is-moving");
    flight = Flip.from(state, {
      duration: 0.7,
      ease: "power3.inOut", // moving across the screen → ease-in-out
      scale: true,
      absolute: true,
      onComplete: () => cursor.classList.remove("is-moving"),
    });
  };

  gsap.utils.toArray<HTMLElement>("[data-cursor-slot]").forEach((slot) => {
    const section = slot.closest("section");
    if (!section) return;
    ScrollTrigger.create({
      trigger: section,
      start: "top 50%",
      end: "bottom 50%",
      onToggle: (self) => self.isActive && moveTo(slot),
    });
  });

  gsap.delayedCall(0.4, () => (ready = true));

  return () => {
    flight?.progress(1);
    cursor.classList.remove("is-moving");
    home.appendChild(cursor);
  };
}

/* ── Projects showcase ────────────────────────────────────── */

/**
 * Desktop projects: the list scrolls normally, the terminal window on the
 * right is CSS-sticky. Whichever item crosses the middle of the viewport
 * becomes active — its screenshot wipes in over the previous one (from the
 * bottom when scrolling down, from the top when scrolling up, so the motion
 * always follows the scroll) and the window's path scrambles to its slug.
 */
function showcase(animate: boolean): Cleanup | undefined {
  const root = document.querySelector<HTMLElement>("[data-showcase]");
  if (!root) return;

  const items = gsap.utils.toArray<HTMLElement>("[data-showcase-item]", root);
  const media = gsap.utils.toArray<HTMLElement>("[data-showcase-media]", root);
  const path = root.querySelector<HTMLElement>("[data-showcase-path]");
  if (!items.length || items.length !== media.length) return;

  let current = 0;
  let z = 1;

  const dim = (active: number) =>
    items.forEach((el, i) => (el.style.opacity = i === active ? "1" : "0.3"));
  dim(0);

  const activate = (i: number) => {
    if (i === current) return;
    const down = i > current;
    const prev = media[current];
    const next = media[i];
    const slug = next.dataset.slug ?? "";
    current = i;
    dim(i);

    gsap.set(next, { zIndex: ++z, visibility: "visible" });

    if (!animate) {
      gsap.set(prev, { visibility: "hidden" });
      if (path) path.textContent = slug;
      return;
    }

    gsap.fromTo(
      next,
      { clipPath: down ? "inset(100% 0% 0% 0%)" : "inset(0% 0% 100% 0%)" },
      {
        clipPath: "inset(0% 0% 0% 0%)",
        duration: 0.85,
        ease: "expo.inOut",
        overwrite: "auto",
        onComplete: () => {
          // Hide whatever is now fully covered (unless it became active again).
          if (media[current] !== prev) gsap.set(prev, { visibility: "hidden" });
        },
      },
    );
    gsap.fromTo(next, { scale: 1.08 }, { scale: 1, duration: 1.2, ease: EASE, overwrite: "auto" });

    if (path) {
      gsap.to(path, {
        duration: 0.6,
        scrambleText: { text: slug, chars: "lowerCase", speed: 0.6 },
        overwrite: true,
      });
    }
  };

  items.forEach((item, i) => {
    ScrollTrigger.create({
      trigger: item,
      start: "top 55%",
      end: "bottom 55%",
      onToggle: (self) => self.isActive && activate(i),
    });
  });

  return () => {
    items.forEach((el) => (el.style.opacity = ""));
    if (path) path.textContent = media[0].dataset.slug ?? "";
  };
}

/* ── Section headings ─────────────────────────────────────── */

function labels() {
  gsap.utils.toArray<HTMLElement>("[data-scramble]").forEach((el) => {
    const text = el.textContent ?? "";
    gsap
      .timeline({ scrollTrigger: { trigger: el, start: "top 90%", once: true } })
      .from(el, { autoAlpha: 0, duration: 0.15 })
      .to(
        el,
        {
          duration: 0.9,
          scrambleText: { text, chars: "lowerCase", revealDelay: 0.25, speed: 0.5 },
        },
        0,
      );
  });
}

function headings() {
  gsap.utils.toArray<HTMLElement>("[data-split]").forEach((el) => {
    let played = false;

    SplitText.create(el, {
      type: "lines",
      mask: "lines",
      // Re-splits on resize/font load so line breaks stay correct; the tween
      // returned from onSplit is reverted and rebuilt with it.
      autoSplit: true,
      onSplit(self) {
        gsap.set(self.masks, { paddingBottom: "0.1em", marginBottom: "-0.1em" });
        if (played) return; // already revealed — don't hide it again on resize
        return gsap.from(self.lines, {
          yPercent: 110,
          duration: 1,
          stagger: 0.09,
          ease: EASE,
          scrollTrigger: {
            trigger: el,
            start: "top 88%",
            once: true,
            onEnter: () => (played = true),
          },
        });
      },
    });
  });
}

/* ── Blocks & groups ──────────────────────────────────────── */

function reveals() {
  const els = gsap.utils.toArray<HTMLElement>(".reveal");
  if (!els.length) return;

  gsap.set(els, { autoAlpha: 0, y: 24 });
  const show = (batch: Element[]) =>
    gsap.to(batch, {
      autoAlpha: 1,
      y: 0,
      duration: 0.9,
      ease: EASE,
      stagger: 0.08,
      overwrite: true,
    });

  // onLeave too: covers loading already scrolled past (anchor links, reloads).
  ScrollTrigger.batch(els, { start: "top 90%", once: true, onEnter: show, onLeave: show });
}

function staggers() {
  gsap.utils.toArray<HTMLElement>("[data-stagger]").forEach((group) => {
    const subtle = group.dataset.stagger === "sm";
    const kids = Array.from(group.children) as HTMLElement[];
    if (!kids.length) return;

    gsap.set(kids, { autoAlpha: 0, y: subtle ? 8 : 32 });
    const show = (batch: Element[]) =>
      gsap.to(batch, {
        autoAlpha: 1,
        y: 0,
        duration: subtle ? 0.5 : 0.9,
        ease: EASE,
        stagger: subtle ? 0.035 : 0.08,
        overwrite: true,
        // Hand transform back to CSS so hover lifts work normally afterwards.
        clearProps: "transform,opacity,visibility",
      });

    ScrollTrigger.batch(kids, { start: "top 92%", once: true, onEnter: show, onLeave: show });
  });
}

function clips() {
  gsap.utils.toArray<HTMLElement>("[data-clip]").forEach((frame) => {
    const img = frame.querySelector("img");
    const tl = gsap.timeline({
      scrollTrigger: { trigger: frame, start: "top 92%", once: true },
      defaults: { duration: 1.2, ease: EASE },
    });
    tl.fromTo(
      frame,
      { clipPath: "inset(100% 0% 0% 0%)" },
      { clipPath: "inset(0% 0% 0% 0%)", clearProps: "clipPath" },
      0.1,
    );
    if (img) tl.from(img, { scale: 1.15, clearProps: "transform" }, 0.1);
  });
}

/**
 * Stats roll in like a mechanical counter: each digit is a column holding
 * 0–9 twice, and spins down to its value (so every digit makes at least one
 * full turn). Prefix/suffix ("+", "%") stay put. The final value lives in
 * aria-label, the spinning columns are aria-hidden.
 */
function odometers(cleanups: Cleanup[]) {
  gsap.utils.toArray<HTMLElement>("[data-odometer]").forEach((el) => {
    const raw = el.dataset.odometer ?? "";
    if (!/\d/.test(raw)) return;

    const original = el.innerHTML;
    el.setAttribute("aria-label", raw);
    el.textContent = "";

    const wrap = document.createElement("span");
    wrap.className = "odo";
    wrap.setAttribute("aria-hidden", "true");

    const strips: Array<{ strip: HTMLElement; digit: number }> = [];
    for (const ch of raw) {
      if (/\d/.test(ch)) {
        const col = document.createElement("span");
        col.className = "odo-col";
        const strip = document.createElement("span");
        strip.className = "odo-strip";
        for (let n = 0; n < 20; n++) {
          const d = document.createElement("span");
          d.textContent = String(n % 10);
          strip.appendChild(d);
        }
        col.appendChild(strip);
        wrap.appendChild(col);
        strips.push({ strip, digit: Number(ch) });
      } else {
        const s = document.createElement("span");
        s.textContent = ch;
        wrap.appendChild(s);
      }
    }
    el.appendChild(wrap);

    cleanups.push(() => {
      el.innerHTML = original;
      el.removeAttribute("aria-label");
    });

    // Each strip is 20 rows tall: row k sits at yPercent -(k / 20) * 100.
    gsap.to(
      strips.map((s) => s.strip),
      {
        yPercent: (i: number) => -((10 + strips[i].digit) / 20) * 100,
        duration: 2,
        ease: "expo.out",
        stagger: 0.12,
        scrollTrigger: { trigger: el, start: "top 88%", once: true },
      },
    );
  });
}

/* ── Footer ───────────────────────────────────────────────── */

/**
 * The footer is sticky underneath the page sheet, so its own position never
 * changes — the reveal is measured off the sheet's bottom edge instead, and
 * the wordmark's letters rise in step with the curtain lifting (scrubbed).
 */
function footerReveal() {
  const sheet = document.getElementById("page-sheet");
  const footer = document.getElementById("site-footer");
  const mark = footer?.querySelector<HTMLElement>("[data-wordmark]");
  if (!sheet || !footer || !mark) return;

  const split = SplitText.create(mark, { type: "chars", mask: "chars" });
  gsap.set(split.masks, { paddingBottom: "0.1em", marginBottom: "-0.1em" });

  gsap.from(split.chars, {
    yPercent: 110,
    ease: "none",
    stagger: 0.04,
    scrollTrigger: {
      trigger: sheet,
      start: "bottom bottom",
      end: () => `+=${footer.offsetHeight}`,
      scrub: 0.6,
    },
  });
}

/* ── Pointer ──────────────────────────────────────────────── */

function magnetic(cleanups: Cleanup[]) {
  gsap.utils.toArray<HTMLElement>("[data-magnetic]").forEach((el) => {
    const xTo = gsap.quickTo(el, "x", { duration: 0.5, ease: "power3" });
    const yTo = gsap.quickTo(el, "y", { duration: 0.5, ease: "power3" });

    const onMove = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - (r.left + r.width / 2)) * 0.22);
      yTo((e.clientY - (r.top + r.height / 2)) * 0.3);
    };
    const onLeave = () => {
      xTo(0);
      yTo(0);
    };

    el.addEventListener("pointermove", onMove, { passive: true });
    el.addEventListener("pointerleave", onLeave);
    cleanups.push(() => {
      el.removeEventListener("pointermove", onMove);
      el.removeEventListener("pointerleave", onLeave);
    });
  });
}
