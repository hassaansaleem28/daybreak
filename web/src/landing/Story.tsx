import { Check, PackageCheck, Undo2, Wrench } from 'lucide-react';
import { AnimatePresence, motion, useMotionValueEvent, useReducedMotion, useScroll } from 'motion/react';
import { useRef, useState } from 'react';
import { Say, wrap } from './parts';

const scenes = [
  { name: 'Before the update', text: 'A bulk order arrives with the quantity left blank. The system sends it back, as it should.' },
  { name: 'After the update', text: 'The update quietly fills the blank with a 1. The order goes out, and nobody typed that number. No error appears.' },
  { name: 'With the suggested fix', text: 'Daybreak proposes a one-line fix, tests it, and the order is sent back again. The fix waits for you.' },
];

function Scene({ step }: { step: number }) {
  const still = useReducedMotion();
  const through = step === 1;
  const travel = through ? ['3%', '25%', '25%', '63.5%'] : ['3%', '27%', '22%'];
  return (
    <div className="relative mx-auto h-[270px] max-w-[980px] overflow-hidden rounded-[22px] border border-line bg-panel md:h-[clamp(250px,37vh,340px)]" aria-hidden="true">
      <div className="absolute inset-x-0 bottom-0 h-[58px] border-t border-line bg-sunk md:h-[74px]" />
      <PackageCheck className="absolute right-[9%] bottom-[84px] size-20 text-idle md:bottom-[106px] md:size-32" strokeWidth={1.1} />
      {/* Gate */}
      <div className="absolute bottom-[58px] left-[60%] h-[150px] w-2 rounded-t-full bg-ink md:bottom-[74px] md:h-[clamp(140px,21vh,190px)]">
        <motion.span key={step} className="absolute -top-3 left-1/2 size-6 -translate-x-1/2 rounded-full ring-4 ring-panel" initial={{ backgroundColor: 'var(--idle)' }}
          animate={{ backgroundColor: through ? 'var(--ember)' : 'var(--pass)' }} transition={{ delay: still ? 0 : 0.7, duration: 0.2 }} />
        <motion.span className="absolute top-9 right-1 h-2.5 w-[74px] origin-right rounded-full bg-sun md:w-[104px]" initial={false}
          animate={{ rotate: through ? 78 : 0 }} transition={{ delay: through && !still ? 0.75 : 0, type: 'spring', stiffness: 170, damping: 16 }} />
      </div>
      {step === 2 && <motion.p className="absolute bottom-[96px] left-[60%] z-10 ml-4 flex items-center gap-1.5 rounded-full bg-sun px-3 py-1.5 text-[13px] font-semibold whitespace-nowrap text-[#2a1c05] md:bottom-[136px] md:text-[14px]" initial={{ opacity: 0, x: still ? 0 : 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.3 }}><Wrench className="size-3.5" />Fix added</motion.p>}
      {/* Order slip */}
      <motion.div key={`slip-${step}`} className="absolute bottom-[58px] w-[118px] rounded-t-[12px] border border-b-0 border-line bg-page p-3 shadow-lg md:bottom-[74px] md:w-[218px] md:p-5"
        initial={{ left: still ? travel.at(-1) : travel[0] }} animate={{ left: still ? travel.at(-1) : travel }}
        transition={{ duration: through ? 1.9 : 1.15, times: through ? [0, 0.35, 0.5, 1] : [0, 0.65, 1], ease: 'easeInOut' }}>
        <p className="text-[13px] font-semibold md:text-[17px]">Bulk order</p>
        <div className="mt-2.5 space-y-1.5 md:mt-4 md:space-y-2"><i className="block h-1.5 w-4/5 rounded bg-idle md:h-2" /><i className="block h-1.5 w-3/5 rounded bg-idle md:h-2" /></div>
        <div className="mt-3 flex items-center justify-between text-[12px] text-muted md:mt-5 md:text-[15px]">Quantity
          <span className={`grid size-8 place-items-center rounded-lg text-[16px] font-semibold md:size-11 md:text-[21px] ${through ? 'bg-ember-soft text-ember' : 'border-2 border-dashed border-faint'}`}>
            {through && <motion.b initial={{ scale: still ? 1 : 0 }} animate={{ scale: 1 }} transition={{ delay: still ? 0 : 0.7, type: 'spring', stiffness: 380, damping: 16 }}>1</motion.b>}
          </span>
        </div>
      </motion.div>
      <AnimatePresence mode="wait">
        <motion.p key={step} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ delay: still ? 0 : through ? 1.7 : 1, duration: 0.2 }}
          className={`absolute top-4 left-4 flex items-center gap-2 rounded-full px-4 py-2 text-[14px] font-semibold whitespace-nowrap md:top-6 md:left-6 md:text-[16px] ${through ? 'bg-ember text-white' : 'bg-pass-soft text-pass'}`}>
          {through ? 'Shipped by mistake' : <><Undo2 className="size-4" />Sent back for a quantity</>}
        </motion.p>
      </AnimatePresence>
    </div>
  );
}

export function Story() {
  const ref = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] });
  useMotionValueEvent(scrollYProgress, 'change', p => setStep(p < 0.34 ? 0 : p < 0.68 ? 1 : 2));
  const jump = (i: number) => {
    const el = ref.current!;
    scrollTo({ top: el.offsetTop + (el.offsetHeight - innerHeight) * [0.08, 0.5, 0.9][i] });
  };
  return (
    <section id="story" ref={ref} className="relative h-[330vh]">
      <div className={`${wrap} sticky top-0 flex min-h-svh flex-col justify-center pt-24 pb-6 md:pt-20`}>
        <Say first="One blank box." then="One wrong order out the door." />
        <div className="mt-9 md:mt-[4vh]"><Scene step={step} /></div>
        <div className="mx-auto mt-6 grid w-full max-w-[980px] grid-cols-3 gap-2 md:gap-5">
          {scenes.map((s, i) => (
            <button key={s.name} type="button" onClick={() => jump(i)} aria-current={i === step ? 'step' : undefined} className="group flex flex-col border-t-2 border-line pt-3 text-left transition-colors duration-300 aria-[current=step]:border-sun">
              <b className="block text-[13px] leading-snug font-semibold text-muted transition-colors duration-300 group-hover:text-ink group-aria-[current=step]:text-ink md:text-[17px]">{s.name}</b>
              <span className="mt-1.5 hidden text-[15px] leading-relaxed text-muted opacity-65 transition-opacity duration-300 group-aria-[current=step]:opacity-100 md:block">{s.text}</span>
            </button>
          ))}
        </div>
        <p className="mt-4 min-h-[6em] text-[16px] leading-relaxed text-muted md:hidden">{scenes[step].text}</p>
        <p className="mt-2 flex items-center justify-center gap-1.5 text-center text-[13px] text-muted md:mt-[2.4vh]"><Check className="size-3.5 shrink-0" aria-hidden="true" />A real result from testing the Zod 4 update on our sample shop.</p>
      </div>
    </section>
  );
}
