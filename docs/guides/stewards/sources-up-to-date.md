# Keep sources up to date

*For everybody who looks after terms or articles.*

What a definition rests on can change: a standard gets a new edition, a web page disappears. Then somebody has to look whether the definition still holds. termloom
finds what to read again; you decide.

## A newer one

A standard gets a new edition, a procedure a new version. What rests on the old one may not hold any more. So tell termloom:

1. Open the old source, click *Replaced by* under *Add*, and choose the new source. Isn't it there yet? *+ New source for the newer one* makes it.
2. Save. termloom shows everything that still rests on the old one: terms, modules and articles, each with what it says.
3. Answer for each one: does it still hold?

| Answer | What happens |
|---|---|
| **Still right** | It names the new source from now on. Is the place in it another one now, such as clause 4.1 and no longer clause 3? Change that first. |
| **Change it** | Opens the term or article. Correct it, and name the new source there. |
| **Keep the old one** | It goes by the old source on purpose, such as a contract that follows the edition of 2003. It isn't asked again. |

You don't have to finish at once. What is left waits in the **Inbox** of the Workspace, for the people who look after those modules, and `termloom check` warns
about it ([`source-replaced`](../../reference/validation-rules.md#source-replaced)). Readers see on the page of a term that its source was replaced, and by which one.

## Is it still there? { #check }

Web pages disappear, move and change. Ask termloom to visit the addresses of your sources:

```console
$ termloom source check
Visiting 9 pages...
Gone:
  pallet-guide: https://www.carrier.example/pallets
    look for a saved copy: https://web.archive.org/web/20250314/https://www.carrier.example/pallets
Moved:
  epal: https://www.epal.example/euro-pallet
    is now at https://www.epal.example/pallets/euro
The quote isn't there any more:
  waiting-times: https://www.port.example/waiting
    look for a saved copy: https://web.archive.org/web/*/https://www.port.example/waiting
Couldn't check:
  iso-668: https://www.iso.example/standard/668
    The page doesn't let programs read it.
The page has another title:
  tariffs: Tariffs and conditions 2026
5 sources are still there.
Not visited: 2 internal or restricted sources.
To take over these titles, add --titles; name the sources to take only some.
```

It changes nothing, because a page can be away for a day. You decide:

- **Gone:** open the link to the Internet Archive. If there is a copy, put its address in *Saved copy* (`archived`). It opens near the day you read the page, if you
  filled that in.
- **Moved:** put the new address in the source.
- **The quote isn't there any more:** read the page again. Does what rests on it still hold? If the page says something else now, see [A newer one](#a-newer-one).
- **Couldn't check:** this doesn't mean that it is gone. Many websites don't let programs in. Open the address yourself.
- **The page has another title:** `termloom source check --titles tariffs` gives the source that title. That helps after `termloom source collect`, which takes the words of a link as
  the title. A title that you wrote on purpose can stay. termloom compares titles only for web pages, articles and data sets.

It looks for a quote only if you filled in *Quote* (`quote`), and not in a PDF. For a few sources, name them: `termloom source check epal iso-668`.

It works when `lookups.sources` is on, as for [Look it up](sources.md#look-it-up). It sends only the address, so not your quote. It skips internal and restricted sources, and never
opens an address within your company's network. It visits only sources that have a file. The exit status is 1 when something is gone, has moved or lost its quote.

## Ask an AI assistant

Assistants that use [`termloom ai serve`](../engineers/agents.md) can search the sources and see what rests on each. So you can ask: *what do we base the definition of Euro pallet
on?* or *what must we read again when EN 13698-1 changes?* They see what the website shows, so of an internal source only the title, the number and whom to ask.

An assistant that proposes a change can [name its source](../engineers/agents-changes.md#what-the-change-rests-on). It can only name one that is there, and it can't make a new one.
