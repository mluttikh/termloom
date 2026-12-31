# Is termloom for you?

termloom fits when all of these are true:

- **Several people must agree on what words mean**, and not all of them are ontology experts.
- **The result should be yours**: open files in standard formats, in a Git repository, with the history of every change.
- **Somebody can look after that repository** on GitHub. The others only use the website and the editor.

It can stay a glossary, or grow into a taxonomy or an [ontology](../concepts/pipeline.md).

## Alternatives: when something else fits better

| What you need | What fits better |
| --- | --- |
| Everything that OWL can express, on your own computer | [Protégé](https://protege.stanford.edu/). termloom has the most used parts of OWL. You can also use both: termloom [writes a file for Protégé](../guides/engineers/protege.md) and takes your changes back. |
| One web application where many people edit at the same moment, for a large thesaurus in many languages | [VocBench](https://vocbench.uniroma2.it/), which is free and has roles for editors and validators. It needs a server. |
| A supplier with support, or software that tags your documents with the terms | A commercial product, such as [PoolParty](https://www.poolparty.biz/) or [TopBraid EDG](https://www.topquadrant.com/) |
| Only a website for a SKOS vocabulary that you maintain elsewhere | [Skosmos](https://github.com/NatLibFi/Skosmos) |
| A list of twenty words for one team | A page in your wiki, or a spreadsheet. When it grows, termloom can [import the list](../guides/engineers/spreadsheet.md). |
| No Git and no GitHub at all | One of the web applications above |

## What to know before you start

- **It is young.** termloom is not at version 1.0 yet. Settings and commands can still change; the [changelog](../changelog.md) says when, and
  `termloom upgrade` changes your project along.
- **You can leave.** Your terms are Turtle files that other tools for SKOS and OWL can read, with or without termloom.
- **It needs GitHub** for feedback, reviews and publishing: GitHub.com, Enterprise Cloud or Enterprise Server. See [Company GitHub](../guides/admins/company-github.md).
  On your own computer, the editor, the checks and the website work without it.

Not sure? [Look at the demo](demo.md) first: it needs nothing installed.
