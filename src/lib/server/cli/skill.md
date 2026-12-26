---
name: okane
description: Read and change the user's personal finances in Okane ({{SITE}}) with the okane command-line tool. Use when the user asks about their spending, income, balances, accounts, transactions, categories, rules, exchange rates or bank statements, or wants to categorise, rename, leave out, add or import transactions in Okane.
---

# Okane

`okane` below means `node <this skill's folder>/scripts/okane.mjs`, with Node 20 or newer, or Bun.

## Signing in

Check with `okane status`. If not signed in, run `okane login` in the background: it prints a link and a code and waits 10 minutes. Give both to the user, who allows it in their browser. Never ask for the password. It lasts 30 days; `okane logout` ends it. After the user turns encryption on, sign in again.

## Rules

- Read with `--json`. Amounts are in the account's currency, negative is money out, dates are in Kyiv time.
- Run every change with `--dry` first, show the user what will change and wait for their yes.
- Deletes need `--yes`. Add it only if the user asked for that delete.
- Create a category only if the user wants it.
- If the data was changed on another device, read again and retry once.
- Exit codes: 0 done, 1 error, 2 wrong usage, 3 an import needs a part or an account.

## Commands

`okane --help` lists everything, `okane <command> --help` one command. Accounts and connections go by name or ID.

| Task | Command |
| --- | --- |
| Accounts, this month and the last one | `okane overview --json` |
| Accounts and balances | `okane accounts --json` |
| Find transactions | `okane tx --from 2026-11-01 --to 2026-11-30 --search <text in payee> --category Groceries --account <account> --direction out --min 100 --limit 50 --json` |
| Uncategorised transactions | `okane tx --uncategorised --json` |
| One transaction with the bank's values | `okane tx show <id> --json` |
| Totals | `okane summary <by> --from 2026-01-01 --currency UAH --json` (`<by>`: month, year, weekday, day, category, group, payee, account, bank, mcc, currency) |
| Change a transaction | `okane tx set <id> --category Groceries --payee "Silpo" --note "..." --left-out yes` |
| Back to the bank's values | `okane tx revert <id>` |
| Add a cash entry | `okane tx add --account <cash account> --amount -120.50 --date 2026-12-01 --payee Market --category Groceries` |
| Categories | `okane categories`, `categories add/rename/move/delete` |
| Groups of categories | `okane groups`, `groups add/rename/delete` |
| Rules | `okane rules`, `rules preview --when "payee contains silpo"`, `rules add --name Silpo --when "payee contains silpo" --category Groceries`, `rules enable/disable/delete <id>` |
| Exchange rates | `okane rates USD --date 2026-12-01 --amount 100 --json`, `okane rates refresh` |
| Banks and accounts | `okane connections`, `connections add <bank>`, `accounts add-cash <name> --currency UAH`, `accounts rename <account> <new name>` |
| Import a bank statement | `okane import <file> --connection <connection> [--part <card or currency>] [--account <account> \| --new-account <name>]` |

A new rule also applies to old transactions. A transaction left out (`hidden` in the JSON) is not in the sums; `tx` shows it with `--all`.

## Importing statements

Files the banks export: CSV from Monobank, Revolut and Česká spořitelna, Excel from Privatbank and OTP bank, PDF from Air Bank. When a file has several cards or currencies, or no account is given, it exits with code 3 and lists them; run it again with `--part`, and `--account` or `--new-account`. Always ask the user which account it is. Give several files at once only for the same account.

Transactions already there are skipped. `notInStatement` counts the ones Okane has and the file lacks; they stay. Then run `okane mirrors` to update jars, deposits, bonds and investments.

## Privacy

This is private financial data. Don't send it anywhere else, and quote only what the user needs.
