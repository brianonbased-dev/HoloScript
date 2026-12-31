'use client';

import { useState, useEffect, useCallback } from 'react';
import { ChevronRight, ChevronLeft, Zap, Sparkles, X } from 'lucide-react';
import { useMagicMoment, MAGIC_MOMENT_LAST_STEP } from '../hooks/useMagicMoment';
import { useScenePipeline } from '../hooks/useScenePipeline';
// Removed useSceneStore imported from Studio
import { HelloAnimation } from './HelloAnimation';
import { MagicMomentPreview } from './MagicMomentPreview';
import { CompileTargetGrid } from './CompileTargetGrid';
import { highlightHoloScript, type TokenKind } from '../highlightHoloScript';

// ─── Trait Button Data ───────────────────────────────────────────────────────

interface TraitButton {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
  color: string;
  activeColor: string;
  glowColor: string;
}

const TRAIT_BUTTONS: TraitButton[] = [
  {
    id: 'physics',
    label: '@physics',
    description: 'Watch it fall with gravity',
    icon: <Zap className="h-4 w-4" />,
    color: 'border-amber-500/30 text-amber-400',
    activeColor: 'border-amber-500/60 bg-amber-500/15 text-amber-300 shadow-lg shadow-amber-500/10',
    glowColor: 'bg-amber-500',
  },
  {
    id: 'glow',
    label: '@glow',
    description: 'Add a soft emissive glow',
    icon: <Sparkles className="h-4 w-4" />,
    color: 'border-purple-500/30 text-purple-400',
    activeColor: 'border-purple-500/60 bg-purple-500/15 text-purple-300 shadow-lg shadow-purple-500/10',
    glowColor: 'bg-purple-500',
  },
  {
    id: 'interactive',
    label: '@interactive',
    description: 'Click to interact with it',
    icon: (
      <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
        <path d="M15 15l-2 5L9 9l11 4-5 2zm0 0l5 5M7.188 2.239l.777 2.897M5.136 7.965l-2.898-.777M13.95 4.05l-2.122 2.122M5.636 12.364l-2.122 2.122" />
      </svg>
    ),
    color: 'border-emerald-500/30 text-emerald-400',
    activeColor: 'border-emerald-500/60 bg-emerald-500/15 text-emerald-300 shadow-lg shadow-emerald-500/10',
    glowColor: 'bg-emerald-500',
  },
];

// ─── Animated Step Wrapper ───────────────────────────────────────────────────

function StepTransition({
  visible,
  direction,
  children,
}: {
  visible: boolean;
  direction: 'forward' | 'backward';
  children: React.ReactNode;
}) {
  const [mounted, setMounted] = useState(visible);

  useEffect(() => {
    if (visible) {
      setMounted(true);
    } else {
      const timer = setTimeout(() => setMounted(false), 400);
      return () => clearTimeout(timer);
    }
  }, [visible]);

  if (!mounted) return null;

  const enterFrom = direction === 'forward' ? 'translate-x-12' : '-translate-x-12';

  return (
    <div
      className={`absolute inset-0 transition-all duration-400 ease-out ${
        visible ? 'opacity-100 translate-x-0 scale-100' : `opacity-0 ${enterFrom} scale-[0.98]`
      }`}
    >
      {children}
    </div>
  );
}

// ─── Inline Code Editor ──────────────────────────────────────────────────────

const TOKEN_INK: Record<TokenKind, string | undefined> = {
  keyword: 'text-purple-400 font-semibold',
  trait: 'text-blue-400',
  string: 'text-emerald-400',
  number: 'text-amber-400',
  comment: 'text-gray-400 italic',
  property: undefined,
  plain: undefined,
};

/**
 * Minimal code editor with syntax highlighting: a see-through textarea over a coloured copy.
 *
 * Both layers share one size, one font and one scroller and neither wraps, so the caret, the
 * colours and the line numbers stay on the same line.
 */
function MiniCodeEditor({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative h-full min-h-0 w-full min-w-0 rounded-lg border border-gray-800 bg-gray-950">
      <div className="h-full overflow-auto rounded-lg font-mono text-sm leading-[1.6]">
        <div className="flex min-h-full w-max min-w-full">
          {/* Line numbers */}
          <div
            className="sticky left-0 z-10 w-10 shrink-0 select-none border-r border-gray-800/50 bg-gray-950 px-2 py-4 text-right text-gray-500"
            aria-hidden="true"
          >
            {value.split('\n').map((_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>

          <div className="relative grow">
            {/* Coloured copy */}
            <pre className="pointer-events-none m-0 whitespace-pre p-4 font-mono text-gray-300" aria-hidden="true">
              {highlightHoloScript(value).map((token, i) => (
                <span key={i} className={TOKEN_INK[token.kind]}>
                  {token.text}
                </span>
              ))}
              {'\n'}
            </pre>

            {/* Editable textarea */}
            <textarea
              value={value}
              onChange={(e) => onChange(e.target.value)}
              aria-label="HoloScript code"
              wrap="off"
              className="absolute inset-0 h-full w-full resize-none overflow-hidden whitespace-pre bg-transparent p-4 text-transparent caret-blue-400 outline-none selection:bg-blue-500/30"
              spellCheck={false}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
            />
          </div>
        </div>
      </div>

      {/* "Live" indicator, in the corner the code reaches last */}
      <div className="pointer-events-none absolute bottom-2 right-3 flex items-center gap-1.5">
        <div className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
        <span className="text-[10px] font-medium uppercase tracking-wider text-emerald-400">
          Live
        </span>
      </div>
    </div>
  );
}

// ─── Step Indicator ──────────────────────────────────────────────────────────

function StepDots({ current, total }: { current: number; total: number }) {
  return (
    <div className="flex items-center gap-1.5">
      {Array.from({ length: total }, (_, i) => (
        <div
          key={i}
          className={`h-1.5 rounded-full transition-all duration-300 ${
            i === current
              ? 'w-6 bg-blue-500'
              : i < current
                ? 'w-1.5 bg-blue-500/40'
                : 'w-1.5 bg-gray-700'
          }`}
        />
      ))}
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

interface MagicMomentWizardProps {
  /** Called when the wizard is dismissed or completed */
  onClose: () => void;
}

/**
 * MagicMomentWizard -- a short guided try of HoloScript on the home page.
 *
 *   Step 0 "Hello": Dark screen, animated text, fades to editor
 *   Step 1 "Type": Split-pane editor + live 3D preview
 *   Step 2 "Enchant": Trait discovery buttons + live preview
 *   Step 3 "One More Thing": compile targets reveal, then Done closes the wizard
 *
 * Two steps were taken out because they told the visitor things that were not true. "Share"
 * always ended with "Your scene is live" and a link this page made up; nothing was deployed.
 * "Begin" sent the visitor to an address that only exists on a developer's own computer.
 * Put a share or Studio step back only when the thing it claims really happens.
 */
export function MagicMomentWizard({ onClose }: MagicMomentWizardProps) {
  const currentStep = useMagicMoment((s) => s.currentStep);
  const code = useMagicMoment((s) => s.code);
  const appliedTraits = useMagicMoment((s) => s.appliedTraits);
  const direction = useMagicMoment((s) => s.direction);
  const nextStep = useMagicMoment((s) => s.nextStep);
  const prevStep = useMagicMoment((s) => s.prevStep);
  const setCode = useMagicMoment((s) => s.setCode);
  const applyTrait = useMagicMoment((s) => s.applyTrait);
  const removeTrait = useMagicMoment((s) => s.removeTrait);
  const completeWizard = useMagicMoment((s) => s.completeWizard);
  const skipToWorkspace = useMagicMoment((s) => s.skipToWorkspace);
  const setCompiledScene = useMagicMoment((s) => s.setCompiledScene);

  // Show the hello animation on step 0
  const [showHello, setShowHello] = useState(currentStep === 0);
  // Dissolve animation when the wizard is done
  const [dissolving, setDissolving] = useState(false);

  // Compile the code in real-time
  const { r3fTree, errors } = useScenePipeline(code);

  // Sync compiled scene back to store
  useEffect(() => {
    setCompiledScene(r3fTree);
  }, [r3fTree, setCompiledScene]);

  // Handle hello animation completion
  const handleHelloComplete = useCallback(() => {
    setShowHello(false);
    nextStep(); // Move from step 0 to step 1
  }, [nextStep]);

  // Done on the last step: dissolve, then back to the page the visitor came from
  const handleDone = useCallback(() => {
    setDissolving(true);
    setTimeout(() => {
      completeWizard();
      onClose();
    }, 600);
  }, [completeWizard, onClose]);

  // Handle skip
  const handleSkip = useCallback(() => {
    skipToWorkspace();
    onClose();
    // In the V2 landing page version, skipping returns you to the landing page!
    // No redirect to studio on skip, unless we want to force them there.
  }, [skipToWorkspace, onClose]);

  // Step 0: Hello animation
  if (showHello && currentStep === 0) {
    return <HelloAnimation onComplete={handleHelloComplete} />;
  }

  return (
    <div
      className={`fixed inset-0 z-50 flex overflow-y-auto transition-all duration-[600ms] ease-out ${
        dissolving ? 'opacity-0 scale-110' : 'opacity-100 scale-100'
      }`}
      style={{ background: 'radial-gradient(ellipse at center, #0f0f23 0%, #030308 100%)' }}
    >
      {/* Skip button */}
      <button
        onClick={handleSkip}
        className="absolute right-6 top-6 z-10 flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs text-gray-500 transition hover:bg-white/5 hover:text-gray-300"
      >
        Skip
        <X className="h-3.5 w-3.5" />
      </button>

      {/* Main content area */}
      <div className="relative m-auto w-full max-w-5xl px-6 py-16">
        {/* Step content */}
        <div className="relative min-h-[520px]">
          {/* ── Step 1: Type ── */}
          <StepTransition visible={currentStep === 1} direction={direction}>
            <div className="flex flex-col gap-4">
              <div className="text-center">
                <p className="text-2xl font-light tracking-tight text-white">
                  Type code. See it <span className="text-blue-400">live</span>.
                </p>
                <p className="mt-1 text-sm text-gray-400">
                  Edit the code below and watch the 3D preview update in real time
                </p>
              </div>

              {/* Split pane: Editor + Preview */}
              <div className="grid grid-cols-1 grid-rows-2 gap-4 sm:grid-cols-2 sm:grid-rows-1" style={{ height: '400px' }}>
                {/* Left: Code editor */}
                <MiniCodeEditor
                  value={code}
                  onChange={setCode}
                />

                {/* Right: Live 3D preview */}
                <MagicMomentPreview
                  compiledScene={r3fTree}
                  autoRotate
                  errors={errors}
                />
              </div>
            </div>
          </StepTransition>

          {/* ── Step 2: Enchant ── */}
          <StepTransition visible={currentStep === 2} direction={direction}>
            <div className="flex flex-col gap-4">
              <div className="text-center">
                <p className="text-2xl font-light tracking-tight text-white">
                  Add <span className="text-blue-400">superpowers</span>.
                </p>
                <p className="mt-1 text-sm text-gray-400">
                  Click a trait to enchant your object. Watch the 3D preview respond instantly.
                </p>
              </div>

              {/* Split layout: Code + Preview */}
              <div className="grid grid-cols-1 grid-rows-2 gap-4 sm:grid-cols-2 sm:grid-rows-1" style={{ height: '340px' }}>
                {/* Left: Code editor */}
                <MiniCodeEditor
                  value={code}
                  onChange={setCode}
                />

                {/* Right: Live 3D preview */}
                <MagicMomentPreview
                  compiledScene={r3fTree}
                  autoRotate={false}
                  errors={errors}
                />
              </div>

              {/* Trait buttons */}
              <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                {TRAIT_BUTTONS.map((trait) => {
                  const isActive = appliedTraits.includes(trait.id);
                  return (
                    <button
                      key={trait.id}
                      onClick={() => {
                        if (isActive) {
                          removeTrait(trait.id);
                        } else {
                          applyTrait(trait.id);
                        }
                      }}
                      className={`group relative flex items-center gap-2.5 rounded-xl border px-3 py-3 sm:px-5 transition-all duration-300 ${
                        isActive ? trait.activeColor : `${trait.color} bg-transparent hover:bg-white/[0.03]`
                      }`}
                    >
                      <span className="hidden sm:block">{trait.icon}</span>
                      <div className="text-left">
                        <p className="text-sm font-mono font-semibold">{trait.label}</p>
                        <p className="hidden text-[10px] text-gray-500 group-hover:text-gray-400 transition sm:block">
                          {trait.description}
                        </p>
                      </div>
                      {/* Pulse glow when active */}
                      {isActive && (
                        <div className={`absolute -inset-px rounded-xl ${trait.glowColor} opacity-[0.06] animate-pulse`} />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </StepTransition>

          {/* ── Step 3: One More Thing (the last step) ── */}
          <StepTransition visible={currentStep === MAGIC_MOMENT_LAST_STEP} direction={direction}>
            {/* Scrolls inside its own space if it is ever too tall, so it cannot run under Back and Done */}
            <div className="mx-auto h-full max-w-3xl overflow-y-auto py-2">
              <CompileTargetGrid />
            </div>
          </StepTransition>

        </div>

        {/* ── Bottom navigation ── */}
        <div className="mt-6 flex items-center justify-between">
          {/* Back button */}
          <div className="w-24">
            {currentStep > 1 && (
              <button
                onClick={prevStep}
                className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-sm text-gray-500 transition hover:text-gray-300"
              >
                <ChevronLeft className="h-4 w-4" />
                Back
              </button>
            )}
          </div>

          {/* Step dots */}
          <StepDots current={currentStep - 1} total={MAGIC_MOMENT_LAST_STEP} />

          {/* Next button */}
          <div className="w-24 flex justify-end">
            {currentStep >= 1 && currentStep < MAGIC_MOMENT_LAST_STEP && (
              <button
                onClick={nextStep}
                className="flex items-center gap-1 rounded-lg bg-blue-500/20 px-4 py-1.5 text-sm font-medium text-blue-400 transition hover:bg-blue-500/30"
              >
                {currentStep === 2 ? 'More' : 'Next'}
                <ChevronRight className="h-4 w-4" />
              </button>
            )}
            {currentStep === MAGIC_MOMENT_LAST_STEP && (
              <button
                onClick={handleDone}
                className="flex items-center gap-1 rounded-lg bg-blue-500/20 px-4 py-1.5 text-sm font-medium text-blue-400 transition hover:bg-blue-500/30"
              >
                Done
              </button>
            )}
          </div>
        </div>

      </div>
    </div>
  );
}
