# Skills for the Custom tab (plain text, edit in Notepad or VS Code)

Save the file and the Custom tab picks it up at once (no restart).
Only lines that start with "- " count in Shortcuts, Rules and Words. Everything else is a note for you.

## Shortcuts
Write: - phrase | other phrase => what it should be read as. These work even when the local AI (Ollama) is off.

- except cancelled | excluding cancelled | without cancelled | not cancelled => not ORDER CANCELLED
- not yet billed | yet to bill | balance to bill => unbilled
- already billed | invoiced => billed
- lapsed | past due | overdue => expired not completed
- this financial year | this fy => FY {fy}
- last financial year | previous fy => FY {prev_fy}
- projects of this month | this months projects => expiring from {month_start} to {month_end}

## Rules
Sentences the local AI must follow (local AI only).

- Copy customer and manager names exactly as the person typed them. Never invent a name.
- Fill only what the person asked for. Leave every other field empty.
- A financial year runs April to March.
- "big" or "small" projects have no fixed size unless a rule says so; sort by value instead of inventing an amount.
- "except", "excluding" or "without" means leave that out, never select it.
- Overdue, late or lapsed means the due date is before today and the project is not completed.
- When two amounts are given (value above X and billed below Y) use the first one only.
- Say nothing outside the JSON form.

## Words
Company words (local AI only). Write: - term = meaning

- PO = purchase order (one project line)
- Incharge = Project Manager
- Order value = Order Amt.
- Unbilled = Un-Billed Amt.
- Billed = Billed Amt.
- Expiry = Due Date
- Segment = business segment such as Power, Steel or Oil and Gas
- Job code = Job_Code_No
- Pending = in progress

## Examples
Teach the AI by example (local AI only). Each one needs a Question line and a Form line.

### Unbilled of one customer
Question: how much is left to bill for tata
Form: customers=tata; columns=customer, unbilled

### Completed projects expiring next month
Question: completed projects of jsw expiring next month
Form: customers=jsw; statuses=completed; due_from={next_month_start}; due_to={next_month_end}

### Big orders in a financial year
Question: customer and value above 1 crore in FY 2025-26
Form: columns=customer, value; years=2025-26; amount_column=value; amount_min=1 crore

### Top customers
Question: top 5 customers by total value
Form: columns=customer, value; sort_by=value; sort_desc=yes; top=5; group_by=customer

### Late projects
Question: overdue projects
Form: statuses=in progress; due_to={yesterday}; sort_by=due date; sort_desc=no

### Everything about one manager
Question: all columns of projects handled by anandhan
Form: all_columns=yes; managers=anandhan

## What this file cannot do
It teaches wording only. It cannot add new abilities such as skipping rows or OR between different conditions.

## Ideas
- Define what "big project" means in rupees for your company, then turn it into a shortcut.
