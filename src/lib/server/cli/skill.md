---
name: okane
description: Read and change the user's personal finances in Okane ({{SITE}}) with the okane command-line tool. Use when the user asks about their spending, income, balances, accounts, transactions, categories, rules, subscriptions and regular payments, things they own, dashboards, widgets, exchange rates or bank statements, or wants to change any of these or import transactions in Okane.
---

# Okane

`okane` below means `node <this skill's folder>/scripts/okane.mjs`, with Node 20 or newer, or Bun.

## Signing in

Check with `okane status`. If not signed in, run `okane login` in the background: it prints a link and a code and waits 10 minutes. Give both to the user, who allows it in their browser. Never ask for the password. It lasts 30 days; `okane logout` ends it. After the user turns encryption on, sign in again.

## Rules

- Read with `--json`. Amounts are in the account's currency, negative is money out, dates are in Kyiv time. Totals are in the main currency, unless you add `--currency`.
- Run every change with `--dry` first, show the user what will change and wait for their yes.
- Deletes need `--yes`. Add it only if the user asked for that delete.
- Create a category only if the user wants it.
- If the data was changed on another device, read again and retry once.
- Exit codes: 0 done, 1 error, 2 wrong usage, 3 an import needs a part or an account.

## Commands

`okane --help` lists everything, `okane <command> --help` one command. Everything goes by name or ID, transactions only by ID. `set` changes only the options you give; an empty value clears (`--note ""`).

| Task | Command |
| --- | --- |
| Accounts, this month and the last one | `okane overview --json` |
| Accounts and balances | `okane accounts --json` |
| Find transactions | `okane tx --from 2026-11-01 --to 2026-11-30 --search <text in payee> --category Groceries --account <account> --direction out --min 100 --limit 50 --json` |
| Uncategorised transactions | `okane tx --uncategorised --json` |
| One transaction with the bank's values | `okane tx show <id> --json` |
| Totals | `okane summary <by> --from 2026-01-01 --currency EUR --json` (`<by>`: month, year, weekday, day, category, group, payee, account, bank, mcc, currency) |
| Change transactions | `okane tx set <id> [<id> ...] --category Groceries --payee "Silpo" --note "..." --left-out yes --amount -120.50 --date "2026-12-01 14:30" --status completed` |
| Undo your edits | `okane tx revert <id> [<id> ...]` |
| Add a cash entry | `okane tx add --account <cash account> --amount -120.50 --date 2026-12-01 --payee Market --category Groceries --note "..."`, `tx delete <id> --yes` |
| Categories | `okane categories`, `categories set Groceries --name Food --group Home --icon 🛒 --colour green`, `categories add/rename/move/delete` |
| Groups of categories | `okane groups`, `groups set Home --name House --kind spending`, `groups add/rename/delete` |
| Rules | `okane rules`, `rules show <rule> --json`, `rules set <rule> --priority 10 --name Silpo --when "payee contains silpo" --any --category Groceries --payee Silpo --left-out no --on yes`, `rules preview --when "payee contains silpo"`, `rules add --name Silpo --when "payee contains silpo" --category Groceries`, `rules delete <rule>` |
| Subscriptions and regular payments, what is coming next | `okane regular --json` (`--all` for the stopped ones too), `regular show <payment> --json`, `regular set <payment> --every year`, `regular add <payee> --every month`, `regular delete <payment>`, `regular ignored` (deleted ones), `regular bring-back <payment>` |
| Things they own | `okane things --json`, `things show <thing>`, `things add Laptop --price 1200 --currency USD --bought 2026-12-01 --tx <id>`, `things set <thing> --new-today 900 --used-today 600 --note "..." --photo <file or link> --sold 500 --sold-on 2026-12-01`, `things delete <thing>` |
| Dashboards | `okane dashboards`, `dashboards show <dashboard> --json`, `dashboards add <name>`, `dashboards set <dashboard> --name Home --period 12m --currency USD`, `dashboards delete <dashboard>` |
| Widgets | `okane widgets`, `widgets show <widget> --json` (settings and numbers), `widgets add <name> --on <dashboard> --chart columns --show spending --by month --only "group Food"`, `widgets set <widget> --period 3m`, `widgets place <widget> --on <dashboard> --width half --position 1`, `widgets copy/remove/delete`. Or between filters: `--only "category Groceries" --only "or account Black"`. All settings: `okane widgets --help` |
| Country, main and second currency, formats | `okane settings`, `settings set --country Czechia --currency CZK --second-currency EUR --date-format DD.MM.YYYY --number-format "1 234,56" --week-start Monday` |
| Exchange rates | `okane rates USD --to EUR --date 2026-12-01 --amount 100 --json`, `okane rates refresh` |
| Banks and accounts | `okane connections`, `connections add <bank>`, `accounts add-cash <name> --currency EUR`, `accounts rename <account> <new name>`, `connections rename <connection> <new name>`, `accounts delete`, `connections delete` |
| Import a bank statement | `okane import <file> --connection <connection> [--part <card or currency>] [--account <account> \| --new-account <name>]` |

A new or changed rule also applies to old transactions. Rules run one after another, lowest priority number first: each one sees the payee and category the earlier ones set, but can’t change them again. `--when` in `rules set` replaces all conditions. A transaction left out (`hidden` in the JSON) is not in the sums; `tx` shows it with `--all`.

## Importing statements

Files the banks export: CSV from Monobank, Revolut and Česká spořitelna, Excel from Privatbank and OTP bank, PDF from Air Bank. When a file has several cards or currencies, or no account is given, it exits with code 3 and lists them; run it again with `--part`, and `--account` or `--new-account`. Always ask the user which account it is. Give several files at once only for the same account.

Transactions already there are skipped. `notInStatement` counts the ones Okane has and the file lacks; they stay. Then run `okane mirrors` to update jars, deposits, bonds and investments. `okane connections undo <connection>` undoes the last import.

## Privacy

This is private financial data. Don't send it anywhere else, and quote only what the user needs.
