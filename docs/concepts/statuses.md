# Statuses

Every term has exactly one status, stored with [ADMS](https://www.w3.org/TR/vocab-adms/) as
`adms:status`.

| Status | Stored as | Meaning | On the website |
| --- | --- | --- | --- |
| `draft` | `admsstatus:UnderDevelopment` | Proposed and under discussion. New terms start here. | A *draft* badge. |
| `approved` | `admsstatus:Completed` | Agreed; use it. | An *approved* badge. |
| `deprecated` | `admsstatus:Deprecated` | Was approved, but shouldn't be used any more. | A *deprecated* badge and a notice linking the replacement (`replaced_by` in a spreadsheet, `dcterms:isReplacedBy` in Turtle). |
| `withdrawn` | `admsstatus:Withdrawn` | Was proposed, but rejected before it was approved. | A *withdrawn* badge. |

## Deprecate, don't delete

Once a term is approved, people and systems use its identifier. Deleting the term breaks their links
and loses its history. Deprecate it instead, and say what to use in its place. The editor can't delete
terms for this reason, and `termloom convert from` keeps the files of removed terms unless you pass
`--allow-delete`.

## Who changes a status

Stewards, usually after a [review campaign](../guides/stewards/reviews.md): in the editor's table they
can approve many terms at once. Suggestions from the website never change a status, and a proposed
new term always starts as a draft.
