import { ArrowUpRight } from 'lucide-react';
import { motion, useReducedMotion, useScroll, useSpring, useTransform } from 'motion/react';
import { useRef } from 'react';
import { Mark } from '../lib/Mark';
import { ThemeSwitch } from '../lib/ThemeSwitch';
import dayShot from './dashboard-day.webp';
import nightShot from './dashboard-night.webp';
import { Lead, repo, Say, Sun } from './parts';

export function Nav() {
  return (
    <header className="fixed inset-x-0 top-3 z-50 px-3">
      <nav aria-label="Main" className="glass mx-auto flex h-[58px] max-w-[1080px] items-center gap-1.5 rounded-full pr-2 pl-5 text-[14px]">
        <a href="#top" className="mr-auto flex items-center gap-2.5 text-[17px] font-semibold tracking-tight"><Mark className="h-5" />Daybreak</a>
        <a href="#story" className="hidden px-3 py-2 text-muted hover:text-ink md:block">The problem</a>
        <a href="#shift" className="hidden px-3 py-2 text-muted hover:text-ink md:block">A real shift</a>
        <a href="#limits" className="hidden px-3 py-2 text-muted hover:text-ink md:block">Limits</a>
        <ThemeSwitch className="mx-1 size-10 rounded-full border-transparent bg-transparent shadow-none dark:border-transparent dark:bg-transparent" />
        <a href="/dashboard" className="key key-main !min-h-[42px] !px-4 !text-[14px]">Open dashboard</a>
      </nav>
    </header>
  );
}

export function Hero() {
  const stage = useRef<HTMLDivElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: stage, offset: ['start end', 'start 0.12'] });
  const p = useSpring(scrollYProgress, { stiffness: 140, damping: 30, mass: 0.4 });
  const tilt = useTransform(p, [0.15, 1], [still ? 0 : 24, 0]);
  const size = useTransform(p, [0.15, 1], [still ? 1 : 0.93, 1]);
  const rise = useTransform(p, [0, 1], ['6%', still ? '6%' : '-9%']);
  return (
    <section id="top" className="relative isolate overflow-x-clip px-5 pt-[clamp(120px,17vh,168px)]">
      <div className="relative z-10">
      <Say as="h1" first="Updates land while you sleep." then="Wake up knowing what they break." />
      <Lead>Daybreak reviews the software updates waiting in your project, finds the ones that quietly change how your product behaves, and leaves the decision to you.</Lead>
      <div className="mt-8 flex flex-wrap justify-center gap-2.5">
        <a href="/dashboard" className="key key-main">Open dashboard</a>
        <a href="#shift" className="key key-quiet">Watch a real shift</a>
      </div>
      </div>
      <div ref={stage} className="relative mx-auto mt-[clamp(120px,19vh,190px)] max-w-[1120px]" style={{ perspective: 1400 }}>
        <motion.div style={{ y: rise }} className="pointer-events-none absolute top-0 left-1/2 -z-10 aspect-square w-[min(800px,165vw)] -translate-x-1/2">
          <motion.div className="-mt-[50%]" initial={still ? false : { y: '16%', scale: 0.8 }} animate={{ y: 0, scale: 1 }} transition={{ duration: 1.8, ease: [0.16, 1, 0.3, 1] }}><Sun className="w-full" /></motion.div>
        </motion.div>
        <motion.a href="/dashboard" aria-label="Open the dashboard" style={{ rotateX: tilt, scale: size, transformOrigin: '50% 0%' }}
          className="block overflow-hidden rounded-[14px] border border-line bg-panel shadow-[0_40px_90px_-30px_rgb(10_10_20/0.55)] md:rounded-[20px] md:p-2">
          <img src={dayShot} width={1440} height={900} alt="Daybreak's morning brief: one update is blocked and two need more evidence" className="block w-full rounded-[13px] dark:hidden" />
          <img src={nightShot} width={1440} height={900} alt="Daybreak's morning brief: one update is blocked and two need more evidence" className="hidden w-full rounded-[13px] dark:block" />
        </motion.a>
      </div>
    </section>
  );
}

export function End() {
  const ref = useRef<HTMLElement>(null);
  const still = useReducedMotion();
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'end end'] });
  const y = useTransform(useSpring(scrollYProgress, { stiffness: 120, damping: 28 }), [0, 1], [still ? '50%' : '86%', '50%']);
  return (
    <footer ref={ref} className="relative overflow-hidden pt-32 md:pt-44">
      <div className="relative z-10 px-5">
        <Say first="Good night." then="See you at daybreak." />
        <div className="mt-9 flex flex-wrap justify-center gap-2.5">
          <a href="/dashboard" className="key key-main">Open dashboard</a>
          <a href={repo} className="key key-quiet">View on GitHub<ArrowUpRight className="size-4" aria-hidden="true" /></a>
        </div>
      </div>
      <div className="relative mx-auto mt-10 h-[clamp(200px,34vw,430px)]">
        <motion.div style={{ y }} className="absolute bottom-0 left-1/2 w-[min(900px,150vw)] -translate-x-1/2"><Sun className="w-full" /></motion.div>
      </div>
      <div className="relative z-10 border-t border-line bg-page">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center gap-x-8 gap-y-2 px-5 py-7 text-[13px] text-muted md:px-8">
          <span className="flex items-center gap-2 font-semibold text-ink"><Mark className="h-4" />Daybreak</span>
          <span>Built for WeMakeDevs Night Shift with Tirion, Future AGI Omega and SonarQube Cloud.</span>
          <span className="md:ml-auto">MIT licensed</span>
        </div>
      </div>
    </footer>
  );
}
