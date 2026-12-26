---
name: okane
description: Read and change the user's personal finances in Okane ({{SITE}}) with the okane command-line tool. Use when the user asks about their spending, income, balances, accounts, transactions, categories, rules, exchange rates or bank statements, or wants to categorise, rename, hide, add or import transactions in Okane.
---

# Okane

`okane` below means `node <this skill's folder>/scripts/okane.mjs`, with Node 20 or newer, or Bun. It signs in to {{SITE}} as the user and works with encryption on.

## Signing in

Check with `okane status`. If not signed in, run `okane login` in the background: it prints a link and a code and waits 10 minutes. Give both to the user, who allows it in their browser. Never ask for the password. It lasts 30 days; `okane logout` ends it. After the user turns encryption on, sign in again.

## Rules

- Read with `--json`. Amounts are in the account's currency, negative is money out, dates are in the user's time zone.
- Run every change with `--dry` first, show the user what will change and wait for their yes.
- Deletes need `--yes`. Add it only if the user asked for that delete.
- Create a category only if the user wants it.
- If the data changed meanwhile, read again and retry once.
- Exit codes: 0 done, 1 error, 2 wrong usage, 3 an import needs a part or an account.

## Commands

`okane --help` lists everything, with the fields and operators for `--when`.

| Task | Command |
| --- | --- |
| Overview of accounts and this month | `okane overview --json` |
| Accounts and balances | `okane accounts --json` |
| Find transactions | `okane tx --from 2026-11-01 --to 2026-11-30 --search coffee --category Groceries --account <account> --direction out --min 100 --limit 50 --json` |
| Uncategorised transactions | `okane tx --uncategorised --json` |
| One transaction with bank values | `okane tx show <id> --json` |
| Totals per group | `okane summary category --from 2026-01-01 --currency UAH --json` (`<by>`: month, year, weekday, day, category, categoryGroup, payee, account, provider, mcc, currency) |
| Categorise or edit | `okane tx set <id> --category Groceries --payee "Silpo" --note "..." --hidden yes` |
| Undo an edit | `okane tx revert <id>` |
| Add a cash transaction | `okane tx add --account Cash --amount -120.50 --date 2026-12-01 --payee Market --category Groceries` |
| Categories | `okane categories`, `categories add/rename/move/delete` |
| Category groups | `okane groups`, `groups add/rename/delete` |
| Rules | `okane rules`, `rules preview --when "payee contains silpo"`, `rules add --name Silpo --when "payee contains silpo" --category Groceries`, `rules apply` |
| Exchange rates | `okane rates USD --date 2026-12-01 --amount 100 --json`, `okane rates refresh` |
| Banks and accounts | `okane connections`, `connections add <bank>`, `accounts add-cash <name> --currency UAH`, `accounts rename` |
| Import a bank statement | `okane import <file> --connection <connection> [--part <card or currency>] [--account <account> \| --new-account <name>]` |

## Importing statements

`okane import` takes the files the banks' apps export: CSV from Monobank, Revolut and Česká spořitelna, Excel from PrivatBank and OTP Bank. When a file has several cards or currencies, or no account is given, it exits with code 3 and lists them; run it again with `--part`, and `--account` or `--new-account`. Always ask the user which account it is. Give several files at once only for the same account.

Transactions already there are skipped. `notInStatement` counts the ones Okane has and the file lacks; they stay. Then run `okane mirrors` to update jars, deposits, bonds and investments.

## Privacy

This is private financial data. Don't send it anywhere else, and quote only what the user needs.
