"""
Fine-tunes Qwen2.5 (3B Instruct by default) with LoRA on data/train.jsonl, then writes a GGUF file that Ollama can load.

Run it where there is a GPU (Colab / Kaggle / your own NVIDIA PC):
    python train.py                       # defaults: Qwen2.5-3B-Instruct, 2 epochs
    python train.py --model Qwen/Qwen2.5-7B-Instruct --epochs 2     # bigger model, needs a bigger GPU
    python train.py --quick                # 60 steps, only to check that everything works end to end

It follows the Unsloth fine-tuning notebooks (see Sources in TRAINING_GUIDE.md). It was NOT run by the person who wrote it
(no GPU there), so the first run on your side is also the first test: start with --quick.
"""
import argparse
import json
import os

ap = argparse.ArgumentParser()
ap.add_argument("--model", default="Qwen/Qwen2.5-3B-Instruct")
ap.add_argument("--train", default="data/train.jsonl")
ap.add_argument("--val", default="data/val.jsonl")
ap.add_argument("--epochs", type=float, default=2)
ap.add_argument("--lr", type=float, default=2e-4)
ap.add_argument("--rank", type=int, default=16, help="LoRA size: 16 is a good start, 32 for harder data")
ap.add_argument("--batch", type=int, default=2)
ap.add_argument("--accum", type=int, default=4)
ap.add_argument("--max-len", type=int, default=1024, help="longest example in tokens (the data needs about 500)")
ap.add_argument("--out", default="adarsha_out")
ap.add_argument("--quant", default="q4_k_m", help="GGUF size: q4_k_m (small, good), q8_0 (bigger, a little better)")
ap.add_argument("--quick", action="store_true", help="60 steps only, to test the setup")
args = ap.parse_args()

# Unsloth must be imported before transformers / trl
from unsloth import FastLanguageModel, is_bfloat16_supported  # noqa: E402
from unsloth.chat_templates import train_on_responses_only  # noqa: E402
from datasets import Dataset  # noqa: E402
from trl import SFTConfig, SFTTrainer  # noqa: E402


def read(path):
    with open(path, encoding="utf8") as f:
        return [json.loads(line)["messages"] for line in f if line.strip()]


model, tokenizer = FastLanguageModel.from_pretrained(
    model_name=args.model, max_seq_length=args.max_len, dtype=None, load_in_4bit=True,
)
model = FastLanguageModel.get_peft_model(
    model, r=args.rank, lora_alpha=args.rank * 2, lora_dropout=0.0, bias="none",
    target_modules=["q_proj", "k_proj", "v_proj", "o_proj", "gate_proj", "up_proj", "down_proj"],
    use_gradient_checkpointing="unsloth", random_state=3407,
)


def to_text(messages):
    # the model's own chat format (for Qwen: <|im_start|>system ... <|im_end|>), including the answer
    return {"text": tokenizer.apply_chat_template(messages, tokenize=False, add_generation_prompt=False)}


train_ds = Dataset.from_list([{"messages": m} for m in read(args.train)]).map(lambda r: to_text(r["messages"]))
val_ds = Dataset.from_list([{"messages": m} for m in read(args.val)]).map(lambda r: to_text(r["messages"])) if os.path.exists(args.val) else None
print(f"training examples: {len(train_ds)}   validation examples: {len(val_ds) if val_ds else 0}")
print("one example as the model sees it:\n" + train_ds[0]["text"][:1500])

config = dict(
    dataset_text_field="text", max_seq_length=args.max_len, per_device_train_batch_size=args.batch,
    gradient_accumulation_steps=args.accum, warmup_steps=20, learning_rate=args.lr, logging_steps=20,
    optim="adamw_8bit", weight_decay=0.01, lr_scheduler_type="linear", seed=3407, output_dir=args.out,
    fp16=not is_bfloat16_supported(), bf16=is_bfloat16_supported(), report_to="none", save_strategy="no",
)
if args.quick:
    config["max_steps"] = 60
else:
    config["num_train_epochs"] = args.epochs
if val_ds is not None:
    config["eval_strategy"] = "steps"
    config["eval_steps"] = 200
    config["per_device_eval_batch_size"] = args.batch

try:
    trainer = SFTTrainer(model=model, tokenizer=tokenizer, train_dataset=train_ds, eval_dataset=val_ds, args=SFTConfig(**config))
except TypeError:  # newer trl versions call it processing_class
    trainer = SFTTrainer(model=model, processing_class=tokenizer, train_dataset=train_ds, eval_dataset=val_ds, args=SFTConfig(**config))

# learn ONLY from the answers (the filled form), not from the long instructions or the question
trainer = train_on_responses_only(trainer, instruction_part="<|im_start|>user\n", response_part="<|im_start|>assistant\n")

trainer.train()

model.save_pretrained(os.path.join(args.out, "lora"))        # the small LoRA files (keep them: you can train on from here)
tokenizer.save_pretrained(os.path.join(args.out, "lora"))
gguf_dir = os.path.join(args.out, "gguf")
model.save_pretrained_gguf(gguf_dir, tokenizer, quantization_method=args.quant)  # the one file Ollama loads
print(f"\nDone. Take the .gguf file from {gguf_dir} (and Modelfile) to the PC that runs Ollama. See TRAINING_GUIDE.md, step 6.")
