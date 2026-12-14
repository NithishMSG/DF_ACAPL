# Training your own question-reading model (Adarsha Insight, Custom tab)

This kit teaches a small AI model (Qwen2.5) to read the questions typed in the Custom tab, including spelling mistakes and many conditions at once, and to fill in the same filter form the app already uses. It runs in your own Ollama, so your project data never goes to a cloud AI.

**What was tested here and what was not** (read this first):

| Part | Tested here? |
|---|---|
| `make_dataset.js` (builds the training data), `validate_dataset.js`, `eval.js` (scores a model), `prompt.js` | Yes. Run in a sandbox: 6,000 examples generated, all passed the validator; the scoring script was checked against a stand-in Ollama. |
| The `ask.js` patch (step 8) | Yes, on a copy of your `ask.js` from this chat (a stand-in Ollama received the trained prompt and its answer was read correctly). Your newer `ask.js` may differ, so apply it by hand. |
| `train.py`, `Modelfile`, the GGUF export | **No.** There is no GPU here. `train.py` follows the Unsloth notebooks and passes a syntax check only. Your first run is its first test, so always start with `--quick`. |
| Time and GPU size | I have not measured them. The numbers below are rough. |

---

## 1. How it works

```
 question typed  ->  trained model fills the FORM  ->  the app checks every name against your real data  ->  SQL built by the app
```

* The model never writes SQL. It only fills the form (customers, managers, status, amount, dates, sort, top, group, "except"...). The app already turns that form into safe SQL with placeholders, so a wrong guess cannot damage anything.
* It does not memorise your data. Projects change daily. It learns how people ask, and to copy names exactly as typed. The app then matches the typed name to the real one.
* The rule-based reader still runs first. The model is only used when the rules cannot read the question (the order in `ask.js` does not change).

## 2. Keeping your data safe (the important part)

You said you cannot risk the data, so the kit is built like this:

1. **Training uses made-up names only.** `make_dataset.js` invents customers (`KELMAR STEEL LIMITED`), managers and job codes. The model learns the skill of copying a name, not your names.
2. **Your real names are used only to test**, on your own PC (`data_local/`, `names.local.json`). Never upload those two.
3. Only `config.shared.json` (column names and statuses) is used for training. They are not secret, and they make the prompt match your app.
4. If you add your own real questions (step 3), **replace real customer and manager names with made-up ones** before uploading to Colab or Kaggle, or train on your own PC.

If your company's rule is "nothing leaves the PC at all", train on a PC with an NVIDIA GPU (step 5, option B). Everything else works the same.

## 3. What you need

* The app running (`node server.js`) and **Node 18 or newer** (you already have it).
* For training only: a GPU. Options: Google Colab (free T4 GPU), Kaggle notebooks (free GPU hours), or your own PC with an NVIDIA GPU. The 3B model with 4-bit LoRA is meant to fit small GPUs (about 8 GB is a comfortable guess, not measured).
* Python packages for `train.py`: see `requirements.txt` (on Colab, `pip install unsloth` is enough).
* Ollama on the PC that runs the app (already there: your app uses `qwen2.5:3b`).

Time: on a free Colab T4, a 2-epoch run on about 6,000 examples is probably an hour or two. That is a guess; `--quick` and the log lines will tell you the real speed.

## 4. Step by step

### Step 1. Put the kit in the app folder
Copy this whole folder into `DF_ACAPL` as `DF_ACAPL\training`.

### Step 2. Read your column names and statuses
With the app running, in `DF_ACAPL\training`:
```
node get_names.js
```
It writes `names.local.json` (PRIVATE) and `config.shared.json` (safe).

### Step 3. Add your own real questions (the most valuable data)
Create `real_examples.jsonl`, one JSON per line. See `real_examples.sample.jsonl`. Each line has the question, and only the form fields that matter:
```
{"question":"only completed ones","context":"Columns: Customer Name, Order Amt. | Customer Name: tata","form":{"columns":["customer","value"],"customers":["tata"],"statuses":["completed"]}}
```
Where to find questions: the **Recents** list in the Custom tab, and the questions the app got wrong. Write the correct form for each. Rules for the form:
* names exactly as typed in the question (even with the spelling mistake);
* `years` as `2025-26`; dates as `YYYY-MM-DD`; amounts in rupees (1 lakh = 100000);
* `context` only for follow-ups: the line the app shows for the report on screen.

Aim for 100 to 300 real questions if you can. 20% are kept aside automatically for testing, and the rest count 3 times in training. Without real questions the kit still works, using only generated ones.

### Step 4. Build and check the training data
```
node make_dataset.js --config config.shared.json --real real_examples.jsonl
node validate_dataset.js
```
Without real questions, drop `--real ...`. Useful options: `--n 8000` (size, 4,000 to 8,000 is plenty) and `--seed 11` (a different set).
The validator must say `No problems found.` before you continue. It also shows what is in the data: columns, customers, status, dates, amounts, years, segments, "except", sort/top, group, follow-ups, and non-questions such as "hello".

### Step 5. Train
Upload only these to Colab/Kaggle: `train.py`, `requirements.txt`, `prompt.js`, `prompt_template.txt`, `data/train.jsonl`, `data/val.jsonl`.

**Option A: Google Colab** (Runtime > Change runtime type > a GPU). In cells:
```
!pip install unsloth
!python train.py --quick
```
`--quick` runs 60 steps to prove everything works end to end (including the GGUF export). When it works:
```
!python train.py
```
Then download `adarsha_out/gguf/*.gguf` (Files panel > right click > Download; large file, a few GB).

**Option B: your own PC with an NVIDIA GPU:** `pip install -r requirements.txt`, then the same two commands without `!`.

Defaults (`train.py`): Qwen2.5-3B-Instruct, LoRA rank 16, learning rate 2e-4, 2 epochs, learning only from the answer part. If the validation loss rises while training loss falls, it is over-fitting: use fewer epochs or less data repetition. A bigger model: `--model Qwen/Qwen2.5-7B-Instruct` (needs more GPU memory).

### Step 6. Put the model into Ollama
On the PC that runs the app, put the `.gguf` file next to `Modelfile` (this folder). Rename the file to `adarsha-qwen.gguf` (or change the `FROM` line), then:
```
ollama create adarsha-qwen -f Modelfile
ollama list
```
`adarsha-qwen` should be listed. If Unsloth also wrote its own `Modelfile` in the gguf folder, you may use that instead; keep `temperature 0`.

### Step 7. Measure, before you switch it on
First the "before" score, then the "after" score, on the same made-up-name test set:
```
node eval.js --model qwen2.5:3b --limit 200
node eval.js --model adarsha-qwen --limit 200
```
Then the real test, with your REAL names (this stays on your PC):
```
node make_dataset.js --test-only --names names.local.json --config config.shared.json --no-synthetic --out data_local
node eval.js --model adarsha-qwen --file data_local/test.jsonl
node eval.js --model adarsha-qwen --file data/test_real.jsonl
```
`eval.js` prints how often the whole form is exactly right, the score for every field, the score for each kind of question, the average time, and the first wrong answers with what was wanted. My suggested bar before switching on: clearly better than the plain model on all three tests, and no kind of question much worse. These are my own suggestions, not a rule from any source. Whatever is wrong goes back into step 3.

### Step 8. Switch it on in the app
1. In `config.js`, in the `ai` setting:
```js
ai: { enabled: true, model: 'adarsha-qwen', trained: true },
```
2. In `ask.js`, add these three lines at the very top of `function aiPrompt(all, now, context = '') {`:
```js
  if (aiSettings().trained) { // a model trained with the files in DF_ACAPL\training: ask it exactly the way it was trained
    return require('./training/prompt').buildPrompt({ today: ymd(now), columns: reportColumns().map((c) => c.label), statuses: all.procStatus || [], context });
  }
```
That makes the app ask in exactly the way the model was trained. The long rules and skills-file examples are not sent to a trained model (it would be a different question from the one it learned). Shortcuts in `skills/ai-skills.md` still work, because the code applies them before the model.
3. Restart: `taskkill /F /IM node.exe`, then `node server.js`. Try your questions. To go back, set `trained: false` and `model: 'qwen2.5:3b'`.

### Step 9. Keep improving
When a question is read wrongly in the Custom tab: write the correct form into `real_examples.jsonl`, re-run steps 4 to 7. Retrain from the base model each time (simplest, and the data is small).

## 5. What this model can and cannot do

Can: the 18 fields of the form: columns (or all columns), customers, managers, job codes, years (also "this fy", "last fy"), statuses (also "pending", "not completed", "not cancelled"), segments, amount on value / billed / unbilled with above / below / between and lakh / crore / k, due dates ("next month", "overdue", "next 30 days", "before 31 march 2027", "in march 2027"...), "except / excluding" names, sort, top N / bottom N / first N, group by, and follow-ups that change the report on screen (only, now for, add, remove, also...).

Cannot (yet):
* Average, total and count answers ("avg order value per manager", "how many projects") are done by the rules in `skills.js`, not by the form. The form has no field for them. Adding a field needs a change in the generator, `prompt.js` and the app, then retraining. I can do that if you want.
* Two amount conditions at once: the form has one amount; the rules read two. The model will give one.
* It is a small model. It will be much better than the plain one on messy questions, but not perfect; the app's checks (names must exist, filters only) stay in place for that reason.

## 6. Problems

| Problem | What to do |
|---|---|
| `validate_dataset.js` shows problems | Fix the lines it names (usually your `real_examples.jsonl`) and run step 4 again. |
| `train.py` fails on import or a version error | Install the versions the message names, or use the current Unsloth notebook for Qwen (Sources). Always test with `--quick` first. |
| GPU out of memory | `--batch 1 --accum 8`, or a smaller `--max-len` (the data needs about 500 tokens). |
| GGUF export fails | Not tested here. Try `--quant q8_0`, or save the LoRA files (`adarsha_out/lora`, already saved) and convert following the Unsloth "Saving to GGUF" page. |
| `ollama create` fails | Check the `FROM` file name and that the file is next to `Modelfile`. |
| The model answers in a strange format | Check `trained: true` and the `ask.js` patch (step 8). The prompt must be the one from `prompt.js`. |
| Score is no better than before | More real questions (step 3), more epochs, or a bigger model. Look at the wrong answers `eval.js` prints. |

## 7. What is in this folder

| File | Purpose |
|---|---|
| `TRAINING_GUIDE.md` | This guide |
| `requirements.txt` | Python packages for training |
| `prompt_template.txt`, `prompt.js` | The one place that writes the instructions the model sees (used by training, testing and the app) |
| `get_names.js` | Reads column names, statuses and real names from the running app |
| `make_dataset.js` | Builds the training, validation and test files |
| `validate_dataset.js` | Checks the data files |
| `train.py` | Training with Unsloth, writes a GGUF file |
| `Modelfile` | Loads the GGUF into Ollama |
| `eval.js` | Scores a model on the test questions |
| `real_examples.sample.jsonl` | The format for your own real questions |
| `fake_ollama.js` | Only a test helper (a stand-in Ollama); ignore it |

## 8. Sources

Pages I opened while preparing this kit:
* Unsloth, Fine-tuning LLMs guide (learning rate, epochs, batch sizes, install): https://unsloth.ai/docs/get-started/fine-tuning-llms-guide
* Unsloth, Saving to GGUF (`save_pretrained_gguf`, `q4_k_m`): https://unsloth.ai/docs/basics/inference-and-deployment/saving-to-gguf
* Ollama, Import a GGUF model (`FROM`, `ollama create`): https://docs.ollama.com/import
* Qwen2.5 LoRA fine-tuning on Colab with Unsloth (the load / LoRA / SFTTrainer pattern used in `train.py`): https://dev.to/cchoyon/qwen25-lora-finetuning-colab-4bam

Background (not opened here; check them yourself):
* Unsloth chat templates: https://unsloth.ai/docs/basics/chat-templates
* Ollama Modelfile reference (`TEMPLATE`, `PARAMETER`): https://docs.ollama.com/modelfile
* Ollama structured outputs (the JSON form the app asks for): https://ollama.com/blog/structured-outputs
* Qwen2.5-3B-Instruct model card: https://huggingface.co/Qwen/Qwen2.5-3B-Instruct
* LoRA paper (Hu et al., 2021): https://arxiv.org/abs/2106.09685
* QLoRA paper (Dettmers et al., 2023): https://arxiv.org/abs/2305.14314
