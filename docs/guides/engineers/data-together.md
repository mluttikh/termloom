# Work with a data team

*For those who look after the vocabulary, in the editor or at the command line.*

A data team uses your terms, and you see where. That helps on both sides: you know what a change does to the data before you make it, and the team can ask for a term that it misses.
The data must be [listed and pulled](data.md) first.

## In the editor and on pull requests

Before a change is saved, the editor says what it does to the data that uses it, in the same words
as the pull request's comment (`termloom diff`, under *What this change does*):

- **Deprecating or withdrawing** an entity data uses: "1 column in logistics-mart 1.0.0:
  mart.dim_warehouse.warehouse_type (code XD) still uses Cross-dock. The data team is told to use
  Distribution centre when it next pulls the digest." Without a replacement, it asks for one. The
  Deprecate, Merge and Change identifier dialogs say the same.
- **Changing a code** the data holds for a term: its checks fail at its next pull of the digest,
  until the data team changes the code too.
- **Rewording a name or definition**: the descriptions the data generates from it (database
  comments, table cards) change at its next pull.
- **Deleting** an entity data uses is refused: deprecate it instead.

A term's form lists where data uses it under *Used by*. The *Review room* lists the **requests from
data**, to answer there.

## Answer what data asks for

A data team marks a column or table that needs a term the vocabulary doesn't have, and says what the
term should mean. The *Review room* lists these requests. Answer each one in one of three ways:

- **Start a term…** opens a new term with that text as its definition. Saving the term also saves the
  answer.
- **Use a term that is there…** picks a term, class or property that means it already.
- **No term…** says why there will be none.

On the command line:

```bash
termloom data requests                                         # what is asked, and the answers
termloom add term "Quantity on hand" --module warehousing \
    --answers logistics-mart/InventorySnapshot.quantity_on_hand  # a new term
termloom data answer InventorySnapshot.quantity_on_hand acmeo:grossWeight  # a term that is there
termloom data answer Party.country_code --no "Use the ISO country codes."  # no term
```

The answers to a source are in `data/<source>.answers.json`, beside its manifest, and are reviewed with
your other changes. An answer by itself is a [minor change](../../concepts/how-changes-flow.md).

The data team gets the answers with the vocabulary: the [digest](../../reference/ontology-digest.md)
lists them under `requests`. varda then offers the term in the place that asked for it, and one command
writes it in the table's file; see
[Get an answer to a request](https://mluttikh.github.io/varda/binding/#get-an-answer-to-a-request). In a
dbt project you write it in `meta` yourself.

When the column uses the term, the request is gone from the next manifest, and `termloom data pull` takes
the answer out of the file. An answer is to the words of a request: if the data team asks something else
for the column, or the term is deleted, the request is open again.

The digest and the website are public when your website is. Only a source with `publish: full` or `names`
has its requests and answers in the digest, and only `full` shows them on its page.

## Work beside the data's editor

When you keep the vocabulary and the data on one computer, run both editors:

```bash
termloom edit          # in the vocabulary's project
varda edit             # in the data's project
```

They find each other, without any settings:

- *In data* on a term's page, and *Used by* on its form, have a link **Open** beside each table and
  column. It opens that column in varda. So does each request in the *Review room*.
- In varda, **Start this term** beside a column that wants one opens a new term here, with the name,
  the definition and the module filled in. Saving it answers the request, also when the data team
  hasn't published the request yet.
- varda offers the new term at once, and says that it is newer than the release the data uses.

The pinned files remain what counts: `termloom check` and `varda check` don't look at the other
project. The data team can use the new term once you release the vocabulary and they pull that release.

termloom looks for varda at its usual address, `http://127.0.0.1:8765/`. For another address, or to stop
looking, write a file `ontology.local.yaml` beside `ontology.yaml`. It is for your computer only, so keep it
out of Git (a new project's `.gitignore` has it), and start the editor again:

```yaml title="ontology.local.yaml"
data:
  logistics-mart: http://127.0.0.1:9000/
  finance-mart: false
```

### On the websites

The two editors on the websites know each other as well. A digest and a manifest say in `links` how to open something in the
editor on their website, when it has one:

- **Open** beside a table or column opens it in varda's editor on the data's website, once you pulled a manifest that says so.
  varda writes it when `varda.yaml` has `site` and `web_editor`.
- In varda's editor, **Open the term** and **Start this term** go to the editor on your vocabulary's website, once the data
  project pinned a release that says so.

An editor that runs on your own computer goes first.
