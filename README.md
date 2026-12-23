<p align="center">
  <img src="docs/media/hero.svg" width="100%" alt="Daybreak. Updates land while you sleep. Wake up knowing what they break.">
</p>

<p align="center">
  <a href="https://sonarcloud.io/dashboard?id=hassaansaleem28_daybreak"><img src="https://img.shields.io/github/check-runs/hassaansaleem28/daybreak/main?nameFilter=SonarCloud%20Code%20Analysis&label=SonarQube%20gate&style=flat-square" alt="SonarQube quality gate on main"></a>
  <a href="runs/night-shift/README.md"><img src="https://img.shields.io/badge/unattended%20run-6h%2015m-ffb83d?style=flat-square" alt="Unattended run: 6 hours 15 minutes"></a>
  <img src="https://img.shields.io/badge/node-22.18%2B-4ccb9f?style=flat-square" alt="Node 22.18 or newer">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-7d84d6?style=flat-square" alt="MIT license"></a>
</p>

<p align="center">
  <a href="#try-it-in-two-minutes">Try it</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="runs/night-shift/recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/report.md">Read a real morning report</a> ·
  <a href="docs/reference.md">Reference</a>
</p>

Dependabot opens a pull request. The build is green. You merge it and go to sleep. Two days later someone asks why a broken bulk order went through.

**Daybreak checks those pull requests while you are away.** It finds the ones that quietly change how your app behaves, and in the morning it gives you one clear report. It never merges anything. That button stays with you.

## The problem, with one order

This one is real. It comes from [pull request #2](https://github.com/hassaansaleem28/daybreak/pull/2) in this repo, where Dependabot moved Zod from version 3 to version 4.

<p align="center">
  <img src="docs/media/one-order.svg" width="100%" alt="An order with no quantity reaches two services. Before the upgrade checkout accepts it and the batch importer rejects it. After the upgrade the importer accepts it too. With the proposed fix it is rejected again.">
</p>

Checkout and the batch importer share the same validation. If a customer forgets the quantity at checkout, we assume they want one. If a bulk file forgets it, we should reject the row, because nobody should be guessing warehouse stock.

After the upgrade, both of them say yes. No error, no red build, nothing. You only find out when you ask the same question before and after, and compare the answers. So that is exactly what Daybreak does.

And it is not only my small sample. Apache Airflow merged [the same Chakra UI upgrade](https://github.com/apache/airflow/pull/66225) two times, and had to revert it [two](https://github.com/apache/airflow/pull/67646) [times](https://github.com/apache/airflow/pull/67855). I collected [five stories like this](research/dependabot.md) before writing any code.

## What you see in the morning

<p align="center">
  <img src="docs/media/dashboard.gif" width="100%" alt="The Daybreak dashboard. The morning brief shows one blocked upgrade, then the poll history, the two failed cases, and the proposed one-line repair.">
</p>

You open the dashboard with your chai and it tells you three things: what is blocked, why it is blocked, and what you need to decide. If you want proof, every case, every step and every commit is one click away.

If Daybreak could not check something, it says **unknown**. It will not show you a green tick just to make you feel good.

## Try it in two minutes

You need [Node.js](https://nodejs.org) 22.18 or newer, on Linux or macOS. No GitHub login, no Docker and no API key for this part.

```sh
git clone https://github.com/hassaansaleem28/daybreak.git
cd daybreak
npm ci --ignore-scripts
npm run dashboard:recorded
```

Now open **http://127.0.0.1:4173/dashboard**. This is the actual recorded run, not dummy data. Click **Review the evidence** and see what the upgrade changed.

<details>
<summary><b>Want to run the check yourself?</b></summary>

<br>

```sh
npm run demo
```

This installs both Zod versions side by side, sends the same orders to both, and prints a report path. It should say `BLOCKED`. That is the correct answer, because the upgrade really does break the importer.

</details>

<details>
<summary><b>Port 4173 is already busy?</b></summary>

<br>

```sh
npm run dashboard:recorded -- --port 4180
```

</details>

## How it works

Think of it like a small night team. Each one does its own job and passes the file to the next person.

| | Who | What they do |
|:-:|---|---|
| 1 | **Discovery** | Finds the open Dependabot pull requests and notes the exact commits. |
| 2 | **Impact Analyst** | Follows the package through your code and lists which services it reaches. |
| 3 | **Contract replay** | Runs the same inputs on the old and the new version, inside locked containers with no internet. |
| 4 | **Migration Planner** | Writes down what should happen next. |
| 5 | **Review Agent** | Puts the evidence together and explains the risk in simple words. |
| 6 | **Repair and verify** | Only if you allow it. Asks a model for a small fix, then tests that fix separately. |

The Impact Analyst, Migration Planner and Review Agent are [Omega](https://github.com/future-agi/omega) agents, and Omega runs the full workflow around them. The final decision is made by normal, tested code. **An agent can explain a verdict, but it cannot change one.**

### Pull the plug, it continues

Laptops die. So Daybreak saves its work after every step. Here I kill it in the middle of a job and start it again with the same ID. It picks up the finished work and carries on.

<p align="center">
  <img src="docs/media/recovery.gif" width="85%" alt="Terminal recording. A review is killed during verification, restarted with the same ID, reuses the impact step, reconciles the verification and finishes as blocked.">
</p>

<p align="center"><sub>Output from a real run. Waiting time is cut and the journal lines are shortened to fit.</sub></p>

<details>
<summary><b>Do it on your own machine</b></summary>

<br>

Run these one by one on Linux. The first command kills itself on purpose.

```sh
take="review-$(date +%s)"
node src/main.ts offline --id "$take" --interrupt-verification
node src/main.ts offline --id "$take"
```

Then open `events.jsonl`, next to the report it printed. You will see `impact` was reused and `verification` was not started again. My own recording is [here](runs/night-shift/recovery/events.jsonl).

</details>

## The six-hour run

On 23 December I started it, left it alone, and it worked for **6 hours 15 minutes** without a gap.

| Checked GitHub | Events recorded | Upgrade blocked | Pull requests merged |
|:-:|:-:|:-:|:-:|
| 29 times | 672 | 1 | 0, always |

One time GitHub did not answer. Daybreak waited, tried again and continued. You can read the [morning report](runs/night-shift/recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/report.md), the [raw journal](runs/night-shift/recorded/shift-911d6bc1-6a24-4496-b124-a0699704262d/events-000000.jsonl), or [all the evidence](runs/night-shift/README.md).

## What it cannot do yet

I would rather tell you now than let you find out later.

- **It works on this repo only.** The GitHub connection is locked to `hassaansaleem28/daybreak`, so you cannot point it at your own project yet.
- **The deep check knows one kind of upgrade**, the Zod one above. The other open pull requests get a lighter review and show as *needs evidence*.
- **The agents used no AI model in the six-hour run.** They ran in Omega's offline mode with fixed notes. The checks and the results are real.
- **AI had one job, the fix.** One Groq request on 22 December suggested the logic for [this one-line repair](runs/night-shift/first-repair/proposal.diff). The long run tested it again without calling the model.
- **The fix is only a suggestion.** It passed 16 out of 16 checks on my machine. It is not merged, and the pull request is still blocked.

Next, I want to make it a GitHub App, so any maintainer can install it in one click. The full plan is in the [roadmap](ROADMAP.md).

## Is it safe?

Daybreak only reads from GitHub. It has no code to comment, push, approve or merge. When it tests a pull request, the code runs in containers with no network and no passwords. No AI model is called unless you switch it on yourself.

## Built with

I made this for the [WeMakeDevs Night Shift](https://www.wemakedevs.org/hackathons/nightshift) hackathon.

- **[Tirion](https://www.tirioncode.com)** was the main tool for building it: the runner, the recovery and the first dashboard.
- **[Future AGI Omega](https://github.com/future-agi/omega)** runs the agents, the workflow and the checkpoints.
- **[SonarQube Cloud](https://sonarcloud.io/dashboard?id=hassaansaleem28_daybreak)** checks the code on every push.
- **Codex** helped with research, planning, review and fixes. **Claude** redesigned the dashboard and helped with this README.

## More to read

- [Reference](docs/reference.md) has every command, limit and safety rule.
- [Operator guide](SHIFT.md) explains how to run a long shift.
- [Research](research/dependabot.md) covers the five real incidents behind this idea.

If you find something wrong or confusing, please [open an issue](https://github.com/hassaansaleem28/daybreak/issues).

<p align="center"><sub><a href="LICENSE">MIT license</a> · Made by <a href="https://github.com/hassaansaleem28">Hassaan Saleem</a></sub></p>
