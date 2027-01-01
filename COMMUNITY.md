# Community Code

Community Code is a coding agent for your terminal that runs on computers people share through [Community Tokens](https://communitytokens.org). It is made by the Economy of Wisdom Foundation and built on [OpenCode](https://github.com/anomalyco/opencode) 2.7.0 under the MIT licence. OpenCode's makers have no part in it and do not endorse it.

**Early days:** the program still calls itself OpenCode on screen, and its command is still `opencode`.

## Start

1. Build it with Bun 1.4.4: `bun install`, then `bun run --cwd packages/cli build --single --skip-web-ui`. The program is in `packages/cli/dist`.
2. Open it in a project folder, choose **Connect a provider**, then **Community Tokens**, and enter your key. You can also set `COMMUNITYTOKENS_API_KEY`.
3. Ask for something. The default model is DeepSeek V4.1 Flash. Type `/models` to choose Qwen 4 35B, or a model of your own in Ollama.

A computer on the network answers only if its owner allows tools. Until one does, the gateway answers "tool calls are disabled on boxes serving this model".

## Before you use it

- **The code you work on goes to the computer that answers.** Its owner could read it. Use public code for now.
- **Read a command before you say yes.** The model runs on somebody else's computer, and its commands run on yours.

## What we changed

| Change | Why |
| :--- | :--- |
| Our network is built in, with DeepSeek V4.1 Flash as the default and Qwen 4 35B beside it | It works with a key and no settings file |
| OpenCode's hosted provider is left out | It answers without a key, so your work could go there unnoticed |
| A model that cannot be reached is never swapped for another | Your prompt goes only where you chose |
| It asks before a command, a web address, a folder outside the project, its own controls, and edits to files that start programs | OpenCode allows all of these unasked |
| Conversations are shortened at 160,000 tokens of input at the latest | The gateway takes requests up to 1 MiB |
| Thinking is set to high, with low and max to choose from | vLLM refuses "medium" for DeepSeek V4.1, and answers without thinking stop at 4,096 tokens |
| Updates are off | OpenCode's updater would replace this program |

It still fetches OpenCode's public list of models from `models.opencode.ai`. That request holds none of your work.

## Keep up with OpenCode

The branch `community` holds our version. It starts at the release tag `v2.7.0`. To take a newer release, merge its tag into a branch of its own, run the tests, and open a pull request.
