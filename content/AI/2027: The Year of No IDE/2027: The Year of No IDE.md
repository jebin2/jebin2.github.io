# 2027: The Year of No IDE

![A developer leaning back while AI agents do the work](header.jpg)

In 2013, I built a calendar app in C. I proudly told my mom, "Give it any month and date, and it'll tell you the day!" She did, and it got it right.

She pointed at the wall. "The church gives us that for free."

All that code, just to compete with a free church calendar. And I lost. 😂

Back then, we typed every line ourselves. Today, I don't even have VS Code installed on my personal development machine.

So I'm calling 2027 the Year of No IDE. Not a prediction, just my own story, told for fun. Your IDE is safe. 😂

Here's how that happened.

## From typing code to not opening the file

**2022 – Hello, OpenAI**

I was at Zoho when I first came across OpenAI. Initially, I thought it was some kind of spyware and was genuinely scared to log in.

Eventually, curiosity won. I asked GPT to create an AJAX module, and boom. Done in 5–10 seconds.

Back then, even senior developers were giving juniors tasks to center a div. GPT struggled with it too. For a moment, we thought we had found our solution. Little did we know! 😂

I also got curious about what was happening under the hood and started building neural networks from scratch, starting with a single dot. I documented that journey here: [Building a Neural Network from Scratch](https://jebin.dev/content/ml/learn_from_dot.html).

**2023–2024 – Copy, paste, and expensive context**

AI-generated code was improving, but alignment was still a nightmare. We'd generate blocks of code and paste them into our projects. Even giving Claude a small repository could get expensive.

Copilot was already in VS Code, but the experience wasn't quite there yet.

**2025 – The Cursor era**

I started using Cursor. Slowly, the chat window grew while the code editor got less attention.

At one point, my cursor was literally living in the chat window. I'd ask agents to make changes, review diffs, and sometimes blindly revert huge changes because I wasn't sure what they'd done. 😂

**2026 – Wait, where did my IDE go?**

I came across px0.ai and initially used it as a read-only editor. It got me thinking differently about the whole workflow.

Then VS Code disappeared from my personal machine. (Don't worry, it's still there on my office machine. 😂)

Now I connect to my home server, where Claude spins up the tools and agents it needs. It can interact with my display and browser, and even access my iPhone to test things on an actual device.

I've gone as far as experimenting with an ESP32 to make this whole setup work. I'm spending actual money building infrastructure just to test an app that probably doesn't deserve this much effort. 😂

My role is changing too. Less implementation, more system design, architecture reviews and getting agents to fix things.

Here's a funny example: last week, a teammate and I were fixing an issue where a security tool was blocking a Python package that had a security issue. The solution? Remove one pinned version.

I didn't even open the file. I just asked Claude to remove it. We were both laughing about it. 😂

A bunch of tokens spent to remove one line of code. And I didn't even think twice about it.

## It's not just me

2026 ended with a massive shift towards agents. Three things that caught my attention:

- **Bun** – the core was ported from Zig to Rust by AI agents in around 11 days, though the stable release took a few months.
- **Theo's tsc-rs** – a Rust port of Microsoft's Go-based TypeScript compiler. After months of failed attempts, Theo says Opus 5.5 got there in about two weeks.
- **T3OS** – an operating system built for agents, not for you.

We're entering a weird era of programming. LLMs can generate code faster than we can read or review it. Even compilation time is becoming a bottleneck.

At some point, the bottleneck stopped being writing code and became everything around it.

## What does my 2027 look like?

I don't think I need to understand every implementation line anymore. (Auth, payments and anything that deletes data? Those I still read.) I need to understand the business requirements, whether the architecture makes sense, and whether the application behaves as expected.

That doesn't mean letting agents do whatever they want. If anything, I'm becoming stricter about architecture, because good architecture now helps the agents as much as it helps us.

Clear inputs, outputs and contracts mean an agent can work on one module with less context, fewer tokens and fewer unnecessary changes.

So these are my rules:

**1. One file, one job**

I aim for 600–1,000 lines per file. If it keeps growing, it's probably doing too much. LLMs have a tendency to dump half the application into one file if you let them.

**2. Plug-and-play modules**

If more than one project needs it, it becomes a library.

**3. Clear boundaries and typed contracts**

Clear folder structures, types and interfaces, with each layer sticking to its own job. I should be able to replace a module without understanding the entire codebase.

**4. No hidden magic**

Simple execution paths with no hidden flows. I picked up this idea from Zig. I want to know exactly how something moves through an application.

## Trust the logs and tests, not the agent

Agents can confidently tell you everything is working while the application is completely broken.

So I'm taking logging more seriously. The application should tell its execution story through proper logs, so I can trace what happened without digging through hundreds of files.

If that story doesn't match the architecture I expected, the agent goes back to fix it.

Logs tell us what happened. Tests tell us it still works tomorrow. We need both, and we decide what the tests must prove.

That's why I built Scouter, my logging library. I'm thinking of reviving it to keep logging consistent across agents and MCP. Let's see how that goes!

## Anyway, 2027 is going to be wild

I don't know what the future developer looks like. But my job already feels less about writing code faster, and more about knowing what needs to be built and noticing when the AI has built the wrong thing.

How much of your code did you actually type yourself this week? Be honest. 😂
