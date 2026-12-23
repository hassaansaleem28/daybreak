import { Check, GitMerge, Inbox, Package, ShoppingCart, Undo2, X } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { type ReactNode, useState } from 'react';
import { ContractGauge } from '../lib/ContractGauge';
import { Lead, Say, wrap } from './parts';
import { recorded } from './record';

const { upgrade } = recorded;
const node = 'flex items-center gap-3 rounded-[14px] border border-line bg-page px-4 py-3.5 text-[15px] font-medium';

function Reach() {
  return (
    <div className="mx-auto w-full max-w-[460px]">
      <div className={`${node} mx-auto w-fit`}><Package className="size-5 text-muted" />Zod update</div>
      <svg viewBox="0 0 460 90" className="block w-full" aria-hidden="true" fill="none" strokeWidth="2.5" strokeLinecap="round">
        <motion.path d="M230 4C230 50 112 36 112 86" stroke="var(--pass)" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, ease: 'easeOut' }} />
        <motion.path d="M230 4C230 50 348 36 348 86" stroke="var(--ember)" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.7, delay: 0.15, ease: 'easeOut' }} />
      </svg>
      <div className="grid grid-cols-2 gap-3">
        <div className={node}><ShoppingCart className="size-5 shrink-0 text-pass" /><span>Checkout<small className="block text-[13px] font-normal text-muted">Same as before</small></span></div>
        <div className={`${node} !border-ember !bg-ember-soft`}><Inbox className="size-5 shrink-0 text-ember" /><span>Bulk orders<small className="block text-[13px] font-normal">Behave differently</small></span></div>
      </div>
    </div>
  );
}
function Both() {
  return (
    <div className="flex flex-wrap items-start justify-center gap-x-8 gap-y-6">
      <ContractGauge rows={upgrade.rows} side="baseline" name="Old version" size={186} />
      <ContractGauge rows={upgrade.rows} side="candidate" name="New version" size={186} />
    </div>
  );
}
function History() {
  return (
    <div className="mx-auto w-full max-w-[420px]">
      <ol className="space-y-2.5">
        {['Merged', 'Undone', 'Merged again', 'Undone again'].map((t, i) => (
          <motion.li key={t} initial={{ x: -14, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: i * 0.13, duration: 0.3 }} className={`${node} ${i % 2 ? '!border-transparent !bg-ember-soft' : ''}`} style={{ marginLeft: `${i * 7}%` }}>
            {i % 2 ? <Undo2 className="size-5 text-ember" /> : <GitMerge className="size-5 text-muted" />}{t}
          </motion.li>
        ))}
      </ol>
      <p className="mt-5 text-[14px] text-muted">One update at <a className="underline underline-offset-4 hover:text-ink" href="https://github.com/apache/airflow/pull/67855">Apache Airflow</a>, twice over.</p>
    </div>
  );
}
function Question() {
  return (
    <motion.div initial={{ rotate: -5, y: 20 }} animate={{ rotate: -1.5, y: 0 }} transition={{ type: 'spring', stiffness: 180, damping: 15 }} className="mx-auto w-full max-w-[420px] rounded-[18px] bg-[#ffd98a] p-7 text-[#2a1c05] shadow-xl md:p-9">
      <p className="text-[15px] font-medium">This morning’s question</p>
      <p className="wide-sm mt-3 text-[clamp(26px,3vw,36px)]">Should bulk orders still need a quantity?</p>
      <p className="mt-6 text-[15px]">The update stays blocked until you decide.</p>
    </motion.div>
  );
}
const steps: [string, string, () => ReactNode][] = [
  ['See what it touches', 'Daybreak follows the update to every part of the product that relies on it.', Reach],
  ['Try old against new', 'The same orders run through both versions in sealed containers. Different answers stand out.', Both],
  ['Check the history', 'If an update was merged and undone before, you hear about it first.', History],
  ['Leave one question', 'You get the evidence and the one thing only you can answer.', Question],
];

export function How() {
  const [on, setOn] = useState(0);
  const Visual = steps[on][2];
  return (
    <section className={`${wrap} pt-28 md:pt-40`}>
      <Say first="It does the checking." then="You make the call." />
      <div className="mt-12 grid gap-4 md:mt-16 lg:grid-cols-[4fr_6fr]">
        <ul className="grid content-stretch gap-2">
          {steps.map(([name, text], i) => (
            <li key={name} className="grid"><button type="button" aria-pressed={i === on} onClick={() => setOn(i)} className="group relative rounded-[18px] px-6 py-5 text-left">
              {i === on && <motion.span layoutId="step" className="absolute inset-0 rounded-[18px] border border-line bg-panel" transition={{ type: 'spring', duration: 0.4, bounce: 0.12 }} />}
              <b className="relative block text-[19px] font-semibold tracking-tight text-muted group-hover:text-ink group-aria-pressed:text-ink">{name}</b>
              <span className="relative mt-1 block text-[15px] leading-relaxed text-muted">{text}</span>
            </button></li>
          ))}
        </ul>
        <div className="panel grid min-h-[360px] max-lg:order-first lg:min-h-[430px] place-items-center overflow-hidden !rounded-[22px] p-6 md:p-10">
          <AnimatePresence mode="wait" initial={false}>
            <motion.div key={on} className="w-full" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.14 }}><Visual /></motion.div>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

const times = [
  { big: 'Twice', text: 'The same update was merged and undone two times.', who: 'Apache Airflow', href: 'https://github.com/apache/airflow/pull/67855' },
  { big: 'Backwards', text: 'Updating one package moved two others to older versions.', who: 'Docker Compose', href: 'https://github.com/docker/compose/pull/10519' },
  { big: '44 at once', text: 'A bundle of 44 packages went in after only basic checks.', who: 'Apache Airflow', href: 'https://github.com/apache/airflow/pull/52007' },
];
export function Teams() {
  return (
    <section className={`${wrap} pt-28 md:pt-40`}>
      <Say first="Careful teams get caught." then="Here are three times." />
      <ul className="mt-12 grid gap-4 md:mt-16 md:grid-cols-3">
        {times.map(t => (
          <li key={t.href} className="grid"><a href={t.href} className="group flex flex-col rounded-[22px] border border-line bg-panel p-7 transition-colors hover:border-faint">
            <b className="wide text-[clamp(34px,3.6vw,46px)]">{t.big}</b>
            <span className="mt-4 text-[17px] leading-relaxed text-muted">{t.text}</span>
            <span className="mt-auto pt-8 text-[14px] font-medium underline decoration-line underline-offset-4 group-hover:decoration-ink">{t.who} on GitHub</span>
          </a></li>
        ))}
      </ul>
    </section>
  );
}

export function Limits() {
  const lists: [string, ReactNode, string[]][] = [
    ['It will never', <X key="x" className="mt-1 size-4.5 shrink-0 text-ember" />, ['Merge or approve anything', 'Comment on your project', 'Let AI decide. Fixed rules give the verdict', 'Count missing evidence as a pass']],
    ['Today it can', <Check key="c" className="mt-1 size-4.5 shrink-0 text-pass" />, ['Review npm updates from Dependabot in one project', 'Replay orders for the Zod update in our sample shop', 'Flag every other update as needing more evidence', 'Suggest a fix and test it on your machine']],
  ];
  return (
    <section id="limits" className={`${wrap} scroll-mt-10 pt-28 md:pt-40`}>
      <Say first="It never merges." then="It never guesses." />
      <div className="mx-auto mt-12 grid max-w-[940px] gap-10 md:mt-16 md:grid-cols-2 md:gap-16">
        {lists.map(([name, icon, items]) => (
          <div key={name}><h3 className="text-[15px] text-muted">{name}</h3>
            <ul className="mt-3 divide-y divide-line text-[17px]">{items.map(t => <li key={t} className="flex gap-3 py-3.5">{icon}{t}</li>)}</ul></div>
        ))}
      </div>
    </section>
  );
}
