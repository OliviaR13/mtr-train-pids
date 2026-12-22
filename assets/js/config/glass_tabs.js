// Vue 3 port of GlassTabs (inspired by https://liquidglass.onemorethink.dev/docs/tabs)
// Zero-dependency implementation for static HTML / Vue 3:
// - Selection travels as a clear refractive glass lens on click or drag
// - Clipped selected-color label layer sweeps cleanly with the lens geometry
// - Radiogroup keyboard pattern (single tab stop, ArrowLeft/ArrowRight/Home/End)
// - Respects prefers-reduced-motion

const { ref, computed, watch, nextTick, onMounted, onUnmounted } = Vue;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

function stepSpring(state, target, stiffness, damping, mass, dt) {
    const force = -stiffness * (state.value - target) - damping * state.velocity;
    const accel = force / mass;
    state.velocity += accel * dt;
    state.value += state.velocity * dt;
    return Math.abs(state.value - target) < 0.05 && Math.abs(state.velocity) < 0.05;
}

export default {
    name: 'GlassTabs',
    props: {
        modelValue: {
            type: [String, Number],
            default: null
        },
        options: {
            type: Array,
            required: true
        },
        ariaLabel: {
            type: String,
            default: 'Tabs'
        },
        size: {
            type: String,
            default: 'md'
        },
        disabled: {
            type: Boolean,
            default: false
        }
    },
    emits: ['update:modelValue'],
    setup(props, { emit }) {
        const rootEl = ref(null);
        const lensEl = ref(null);
        const overlayEl = ref(null);
        const itemEls = ref([]);

        const isMoving = ref(false);
        const isTraveling = ref(false);
        const activeIndex = computed(() => {
            const idx = props.options.findIndex((o) => o.value === props.modelValue);
            return idx >= 0 ? idx : 0;
        });

        let trackRect = { width: 0, height: 0, left: 0 };
        let rects = [];
        let rafId = null;
        let lastTime = 0;
        let dragState = null;
        let resizeObserver = null;

        const xSpring = { value: 4, velocity: 0 };
        const wSpring = { value: 120, velocity: 0 };
        const liftSpring = { value: 0, velocity: 0 }; // 0 = resting flat pill, 1 = lifted glass lens

        const reduceMotion = () =>
            window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

        const setItemRef = (el, idx) => {
            if (el) itemEls.value[idx] = el;
        };

        const measure = (snap = false) => {
            const root = rootEl.value;
            if (!root) return;
            const rb = root.getBoundingClientRect();
            trackRect = { width: rb.width, height: rb.height, left: rb.left };
            rects = props.options.map((_, idx) => {
                const el = itemEls.value[idx];
                if (!el) return { x: 4, width: 0 };
                const eb = el.getBoundingClientRect();
                return {
                    x: eb.left - rb.left,
                    width: eb.width
                };
            });

            const cur = rects[activeIndex.value];
            if (cur && snap) {
                xSpring.value = cur.x;
                xSpring.velocity = 0;
                wSpring.value = cur.width;
                wSpring.velocity = 0;
                liftSpring.value = 0;
                liftSpring.velocity = 0;
                applyVisuals();
            }
        };

        const applyVisuals = () => {
            const lens = lensEl.value;
            const ov = overlayEl.value;
            const lift = clamp(liftSpring.value, 0, 1.25);
            const scaleY = 1 + lift * 0.14;
            const scaleX = 1 + lift * 0.035;

            if (lens) {
                lens.style.width = `${Math.max(0, wSpring.value).toFixed(2)}px`;
                lens.style.transform = `translate3d(${xSpring.value.toFixed(2)}px, 0, 0) scale(${scaleX.toFixed(4)}, ${scaleY.toFixed(4)})`;
                lens.style.setProperty('--glass-lift', lift.toFixed(3));
            }

            if (ov && trackRect.width > 0) {
                const leftPx = Math.max(0, xSpring.value);
                const rightPx = Math.max(0, trackRect.width - (xSpring.value + wSpring.value));
                ov.style.clipPath = `inset(0 ${rightPx.toFixed(2)}px 0 ${leftPx.toFixed(2)}px round 999px)`;
                ov.style.webkitClipPath = `inset(0 ${rightPx.toFixed(2)}px 0 ${leftPx.toFixed(2)}px round 999px)`;
            }
        };

        const tick = (now) => {
            const dt = lastTime ? Math.min((now - lastTime) / 1000, 0.032) : 0.016;
            lastTime = now;

            const cur = rects[activeIndex.value];
            if (!cur) {
                rafId = null;
                return;
            }

            let xDone = true;
            let wDone = true;
            let liftDone = true;

            if (reduceMotion()) {
                xSpring.value = cur.x;
                xSpring.velocity = 0;
                wSpring.value = cur.width;
                wSpring.velocity = 0;
                liftSpring.value = 0;
                liftSpring.velocity = 0;
            } else {
                if (!dragState) {
                    xDone = stepSpring(xSpring, cur.x, 340, 29, 0.9, dt);
                    wDone = stepSpring(wSpring, cur.width, 360, 32, 0.9, dt);
                } else {
                    xDone = false;
                    wDone = stepSpring(wSpring, dragState.targetWidth, 380, 34, 0.85, dt);
                }
                const targetLift = dragState ? 1 : (Math.abs(xSpring.value - cur.x) > 1.5 ? 0.92 : 0);
                liftDone = stepSpring(liftSpring, targetLift, 290, 24, 0.75, dt);
            }

            isTraveling.value = Math.abs(xSpring.value - cur.x) > 1.5 || Boolean(dragState);
            isMoving.value = isTraveling.value || liftSpring.value > 0.04;

            applyVisuals();

            if (!xDone || !wDone || !liftDone || dragState) {
                rafId = requestAnimationFrame(tick);
            } else {
                isTraveling.value = false;
                isMoving.value = false;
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

        const nearestIndex = (centerX) => {
            let bestIdx = 0;
            let bestDist = Infinity;
            for (let i = 0; i < rects.length; i++) {
                const c = rects[i].x + rects[i].width / 2;
                const d = Math.abs(centerX - c);
                if (d < bestDist) {
                    bestDist = d;
                    bestIdx = i;
                }
            }
            return bestIdx;
        };

        const selectIndex = (idx, focus = false) => {
            const opt = props.options[idx];
            if (!opt || props.disabled) return;
            if (opt.value !== props.modelValue) {
                emit('update:modelValue', opt.value);
            }
            if (focus) {
                itemEls.value[idx]?.focus();
            }
            ensureRunning();
        };

        const onPointerDown = (e) => {
            if (props.disabled || e.button > 0) return;
            measure(false);
            const root = rootEl.value;
            if (!root) return;
            const rb = root.getBoundingClientRect();
            const px = e.clientX - rb.left;

            const insideLens = px >= xSpring.value && px <= xSpring.value + wSpring.value;
            const hitIdx = nearestIndex(px);
            const hitRect = rects[hitIdx] || { x: 4, width: 80 };

            dragState = {
                id: e.pointerId,
                startX: px,
                grabOffset: insideLens ? px - xSpring.value : hitRect.width / 2,
                moved: false,
                targetWidth: hitRect.width
            };

            if (!insideLens) {
                selectIndex(hitIdx);
            }

            try {
                root.setPointerCapture(e.pointerId);
            } catch { /* ignore */ }

            ensureRunning();
        };

        const onPointerMove = (e) => {
            if (!dragState || dragState.id !== e.pointerId) return;
            const root = rootEl.value;
            if (!root) return;
            const rb = root.getBoundingClientRect();
            const px = e.clientX - rb.left;

            if (Math.abs(px - dragState.startX) > 3) {
                dragState.moved = true;
            }

            const first = rects[0];
            const last = rects[rects.length - 1];
            const minX = first ? first.x : 4;
            const maxX = last ? (last.x + last.width - wSpring.value) : minX;

            let nextX = px - dragState.grabOffset;
            if (nextX < minX) {
                nextX = minX - (minX - nextX) * 0.16;
            } else if (nextX > maxX) {
                nextX = maxX + (nextX - maxX) * 0.16;
            }

            xSpring.value = nextX;
            const center = xSpring.value + wSpring.value / 2;
            const idx = nearestIndex(center);
            const r = rects[idx];
            if (r) {
                dragState.targetWidth = r.width;
            }
            if (dragState.moved && props.options[idx] && props.options[idx].value !== props.modelValue) {
                emit('update:modelValue', props.options[idx].value);
            }
            applyVisuals();
        };

        const onPointerUp = (e) => {
            if (!dragState) return;
            const root = rootEl.value;
            try {
                root?.releasePointerCapture?.(e.pointerId);
            } catch { /* ignore */ }

            if (dragState.moved) {
                const center = xSpring.value + wSpring.value / 2;
                const idx = nearestIndex(center);
                selectIndex(idx);
            }

            dragState = null;
            ensureRunning();
        };

        const onKeyDown = (e) => {
            if (props.disabled) return;
            const lastIdx = props.options.length - 1;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                e.preventDefault();
                selectIndex(activeIndex.value >= lastIdx ? 0 : activeIndex.value + 1, true);
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                e.preventDefault();
                selectIndex(activeIndex.value <= 0 ? lastIdx : activeIndex.value - 1, true);
            } else if (e.key === 'Home') {
                e.preventDefault();
                selectIndex(0, true);
            } else if (e.key === 'End') {
                e.preventDefault();
                selectIndex(lastIdx, true);
            }
        };

        watch(() => props.modelValue, () => {
            nextTick(() => {
                measure(false);
                ensureRunning();
            });
        });

        watch(() => props.options.map((o) => o.label).join('|'), () => {
            nextTick(() => {
                measure(true);
            });
        });

        onMounted(() => {
            nextTick(() => {
                measure(true);
                if (typeof ResizeObserver !== 'undefined' && rootEl.value) {
                    resizeObserver = new ResizeObserver(() => measure(true));
                    resizeObserver.observe(rootEl.value);
                }
            });
        });

        onUnmounted(() => {
            if (rafId !== null) cancelAnimationFrame(rafId);
            if (resizeObserver) resizeObserver.disconnect();
        });

        return {
            rootEl,
            lensEl,
            overlayEl,
            setItemRef,
            activeIndex,
            isMoving,
            isTraveling,
            onPointerDown,
            onPointerMove,
            onPointerUp,
            onKeyDown,
            selectIndex
        };
    },
    template: `
        <div
            ref="rootEl"
            class="glass-tabs"
            :class="['glass-tabs--' + size]"
            role="radiogroup"
            :aria-label="ariaLabel"
            :data-glass-moving="isMoving ? 'true' : null"
            :data-glass-traveling="isTraveling ? 'true' : null"
            @pointerdown="onPointerDown"
            @pointermove="onPointerMove"
            @pointerup="onPointerUp"
            @pointercancel="onPointerUp"
            @keydown="onKeyDown"
        >
            <span ref="lensEl" class="glass-tabs-lens" aria-hidden="true"></span>

            <button
                v-for="(opt, idx) in options"
                :key="opt.value"
                :ref="(el) => setItemRef(el, idx)"
                type="button"
                role="radio"
                class="glass-tabs-item"
                :class="{ 'is-selected': idx === activeIndex }"
                :aria-checked="idx === activeIndex"
                :tabindex="idx === activeIndex ? 0 : -1"
                @click.prevent="selectIndex(idx)"
            >
                <span class="glass-tabs-label">{{ opt.label }}</span>
            </button>

            <div ref="overlayEl" class="glass-tabs-overlay" aria-hidden="true">
                <span
                    v-for="opt in options"
                    :key="opt.value"
                    class="glass-tabs-overlay-item"
                >
                    <span class="glass-tabs-label">{{ opt.label }}</span>
                </span>
            </div>
        </div>
    `
};
