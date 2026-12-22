// MIT License — Bencho (bencho.dev/licence)
// Adapted from LiquidToggle.tsx to a zero-dependency Vue 3 component so it runs
// directly in this static HTML / Vue 3 project without React, TypeScript, or a bundler.

/* ── what this block expects the page to provide ───────

#liq-goo — an SVG filter the stylesheet points at. It is left out of the live DOM
   because the single-body toggle below intentionally runs without the goo pass
   (see the "NO GOO" note). If you later add a multi-blob study, mount it once:

   <svg width="0" height="0" style="position: absolute" aria-hidden="true">
     <defs>
       <filter id="liq-goo" x="-50%" y="-50%" width="200%" height="200%"
               color-interpolation-filters="sRGB">
         <feGaussianBlur in="SourceGraphic" stdDeviation="7" result="smear" />
         <feColorMatrix
           in="smear"
           type="matrix"
           values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 20 -10"
         />
       </filter>
     </defs>
   </svg>
*/

const { ref, watch, onMounted, onUnmounted } = Vue;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/* ── the droplet, and the air round it ─────────────────────
   Scaled proportionally from Bencho's 92x46 (thumb 36, pad 5)
   to fit comfortably inside the settings drawer rows.

   The size is handed to the stylesheet as `--liq-thumb`
   rather than written there as well. The travel maths needs
   it and so does the circle, and two copies of a number that
   must agree is one copy too many. */
const DEFAULT_TRACK = 54;
const DEFAULT_HEIGHT = 28;
const DEFAULT_THUMB = 22;

function stepSpring(state, target, stiffness, damping, mass, dt) {
    const force = -stiffness * (state.value - target) - damping * state.velocity;
    const accel = force / mass;
    state.velocity += accel * dt;
    state.value += state.velocity * dt;
    return Math.abs(state.value - target) < 0.01 && Math.abs(state.velocity) < 0.01;
}

export default {
    name: 'LiquidToggle',
    props: {
        modelValue: {
            type: Boolean,
            default: false
        },
        id: {
            type: String,
            default: undefined
        },
        ariaLabel: {
            type: String,
            default: 'Liquid toggle'
        },
        /* how much the droplet lengthens into its own travel, 0..100 */
        stretch: {
            type: Number,
            default: 36
        },
        /* how fast it crosses, 0..100 */
        speed: {
            type: Number,
            default: 50
        },
        track: {
            type: Number,
            default: DEFAULT_TRACK
        },
        height: {
            type: Number,
            default: DEFAULT_HEIGHT
        },
        thumb: {
            type: Number,
            default: DEFAULT_THUMB
        }
    },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
        const pad = (props.height - props.thumb) / 2;
        const shutX = pad;
        const openX = props.track - props.thumb - pad;
        const midX = (shutX + openX) / 2;

        const rail = ref(null);
        const thumbEl = ref(null);
        const grip = ref(null);

        /* held, so the settling spring knows to keep out of the way
           while a finger owns the thumb */
        let held = false;
        /* the pointer is over the switch. State and not `:hover`,
           because what it drives is a spring in the same transform
           the position lives in — see the note on `swell`. */
        let hot = false;
        let rafId = null;
        let lastTime = 0;
        let prevX = props.modelValue ? openX : shutX;

        const posSpring = { value: prevX, velocity: 0 };
        /* ── ONE BODY. STRETCH, NOT A TRAIL. ─────────────────────
           Area is kept: scaleY is 1/scaleX, so the thumb is the same
           amount of droplet whatever it is doing. */
        const velSpring = { value: 0, velocity: 0 };
        /* ── the hover swell goes in the SAME transform ──────────
           Multiplied into scaleX and scaleY here, it is a swell
           about the droplet's own centre and the position is
           untouched. The stretch stays area-preserving inside it. */
        const swellSpring = { value: 1, velocity: 0 };

        const reduceMotion = () =>
            window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        /* ── the divisor is the whole tuning ─────────────────────
           600 puts the peak stretch around 1.09 at the default
           stretch=36, scaled to the travel ratio so the compact
           settings switch gives the same tactile feel. */
        const lengthen = (v) =>
            1 + Math.min(0.4, Math.abs(v) / 420) * (clamp(props.stretch, 0, 100) / 100);

        const applyTransform = () => {
            if (!thumbEl.value) return;
            const s = swellSpring.value;
            const stretchFactor = reduceMotion() ? 1 : lengthen(velSpring.value);
            const wide = stretchFactor * s;
            const tall = s / stretchFactor;
            thumbEl.value.style.transform = `translate3d(${posSpring.value.toFixed(3)}px, 0, 0) scale(${wide.toFixed(4)}, ${tall.toFixed(4)})`;
        };

        const tick = (now) => {
            const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.032) : 0.016;
            lastTime = now;

            let posDone = true;
            if (!held) {
                const targetX = props.modelValue ? openX : shutX;
                if (reduceMotion()) {
                    posSpring.value = targetX;
                    posSpring.velocity = 0;
                } else {
                    /* ── how the thumb lands when it is let go ───────
                       170/21.5 (mass 0.9) is zeta 0.87: gentle give
                       without a hard stop. */
                    const stiffness = 170 - (50 - props.speed) * 1.1;
                    posDone = stepSpring(posSpring, targetX, stiffness, 21.5, 0.9, dt);
                }
            }

            const instVel = dt > 0 ? (posSpring.value - prevX) / dt : 0;
            prevX = posSpring.value;

            const velDone = stepSpring(velSpring, instVel, 380, 34, 0.6, dt);
            const swellTarget = hot ? 1.035 : 1;
            const swellDone = reduceMotion()
                ? ((swellSpring.value = swellTarget), (swellSpring.velocity = 0), true)
                : stepSpring(swellSpring, swellTarget, 380, 34, 0.6, dt);

            applyTransform();

            if (held || !posDone || !velDone || !swellDone) {
                rafId = requestAnimationFrame(tick);
            } else {
                rafId = null;
                lastTime = 0;
            }
        };

        const ensureRunning = () => {
            if (rafId === null) {
                lastTime = 0;
                rafId = requestAnimationFrame(tick);
            }
        };

        watch(() => props.modelValue, () => {
            ensureRunning();
        });

        /* the component is drawn at whatever fraction the container
           allows, so a client delta has to be divided back out
           before it means anything in the track's own units */
        const local = (clientX) => {
            const el = rail.value;
            if (!el) return 0;
            const b = el.getBoundingClientRect();
            const k = b.width / (el.offsetWidth || b.width) || 1;
            return (clientX - b.left) / k;
        };

        const down = (e) => {
            /* ── NO OFFSET YET. It is taken at the first MOVE. ──────
               Taking the offset at the first move means that move
               produces no displacement at all and every one after
               it tracks the delta — so a drag always starts from
               where the droplet actually is. */
            grip.value = { id: e.pointerId, grab: null, moved: false };
            held = true;
            posSpring.velocity = 0;
            try {
                rail.value?.setPointerCapture(e.pointerId);
            } catch { /* not live */ }
            ensureRunning();
        };

        const move = (e) => {
            const g = grip.value;
            if (!g || g.id !== e.pointerId) return;
            const at = local(e.clientX);
            if (g.grab === null) g.grab = at - posSpring.value;
            const next = clamp(at - g.grab, shutX, openX);
            if (Math.abs(next - posSpring.value) > 0.4) g.moved = true;
            posSpring.value = next;
            applyTransform();

            /* it flips as it passes the middle rather than on release,
               so the track answers under your finger */
            const past = next > midX;
            if (past !== props.modelValue) {
                emit('update:modelValue', past);
            }
        };

        const up = (e) => {
            const g = grip.value;
            if (!g) return;
            grip.value = null;
            /* release is guarded so a missing capture never leaves `held` true */
            try {
                rail.value?.releasePointerCapture?.(e.pointerId);
            } catch { /* never captured */ }
            /* A press that never travelled is a CLICK, and a click toggles */
            if (!g.moved) {
                emit('update:modelValue', !props.modelValue);
            }
            held = false;
            ensureRunning();
        };

        const onEnter = () => {
            hot = true;
            ensureRunning();
        };

        const onLeave = () => {
            hot = false;
            ensureRunning();
        };

        const onKeyDown = (e) => {
            if (e.key !== ' ' && e.key !== 'Enter') return;
            e.preventDefault();
            emit('update:modelValue', !props.modelValue);
        };

        onMounted(() => {
            applyTransform();
        });

        onUnmounted(() => {
            if (rafId !== null) cancelAnimationFrame(rafId);
        });

        return {
            rail,
            thumbEl,
            down,
            move,
            up,
            onEnter,
            onLeave,
            onKeyDown
        };
    },
    template: `
        <button
            ref="rail"
            :id="id"
            type="button"
            class="liq-sw"
            :data-on="modelValue"
            role="switch"
            :aria-checked="modelValue"
            :aria-label="ariaLabel"
            :style="{
                '--liq-track': track + 'px',
                '--liq-height': height + 'px',
                '--liq-thumb': thumb + 'px'
            }"
            @pointerdown="down"
            @pointermove="move"
            @pointerup="up"
            @pointercancel="up"
            @pointerenter="onEnter"
            @pointerleave="onLeave"
            @keydown="onKeyDown"
        >
            <span class="liq-sw-blobs" aria-hidden="true">
                <span ref="thumbEl" class="liq-thumb"></span>
            </span>
        </button>
    `
};
