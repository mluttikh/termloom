# Publish and preview

*For stewards. Publishing goes by itself, on GitHub.*

The website is rebuilt and published whenever something is merged into `main` (the **Publish
website** workflow). There is nothing to do by hand. A merged change is usually online within two
minutes; the workflow's run under **Actions** shows the progress.

[What is on the website](../../reference/website.md) describes each page and every file for programs.

## Previews of pull requests

Every pull request gets a preview at `<website>/preview/pr-<number>/`, with the pages it may change, linked
from a comment on the pull request and updated with every push. See [Previews](../../concepts/previews.md).
The preview is removed when the pull request is closed.

## Identifiers that open

A term's identifier looks like an address, so people paste it in a browser. It opens the term's page when `base_iri` is
under the website's own address (`site.url`):

```yaml
base_iri: https://acme.github.io/logistics/def/
site:
  url: https://acme.github.io/logistics/
```

`termloom build` then makes a small page at each identifier, such as `def/pallet/`, that sends readers on to
`c/pallet.html`. For programs it names the data, with `<link rel="alternate">`. Classes, properties, individuals, groups
and modules get one too. The address of a version, such as `def/ontology/1.0.0/`, leads to that release on GitHub.

With another `base_iri`, such as `https://data.example.com/def/`, only the server at that address can do this: let it send
readers on to the website. After the first release, don't change `base_iri` for this.

## Change the web address

A vocabulary often starts at an address that was only a guess. Until the first [release](../engineers/releases.md) nobody else uses it, so
you can still change it. Look first at what would change:

```bash
termloom refactor address https://w3id.org/acme/def/ --dry-run
```

Without `--dry-run` it changes `base_iri` and every file of the project that says the old address: terms, classes, rules, example data, queries,
saved views and articles. `--prefix` changes the short name too, such as `acme` in `acme:pallet`. In the editor on your own computer it is under
**Settings**, *Web address of the identifiers*. The way back is the same command with the old address.

It also says what you have to do in other places: a data source has the old address in its own project, and a feedback bot has to be deployed again.

**After a release** termloom refuses, because others may use the identifiers. Keep the address. When you can't, for instance because your organization has
another name, let the old address send people on to the new one. An address at [w3id.org](https://w3id.org) is made for that: it can lead to another
website later, and the identifiers stay the same.

## The license and where it comes from

Say what others may do with the vocabulary, and give credit to what it was made from:

```yaml
license:
  title: CC BY 4.0
  url: https://creativecommons.org/licenses/by/4.0/
sources:
  - title: UN/LOCODE
    url: https://unece.org/trade/uncefact/unlocode
```

Both are at the foot of every page, and the license is beside the downloads too. They are in the Turtle and JSON-LD
downloads and in the files of a release, as `dcterms:license` and `dcterms:source`, and in `api/digest.json` and
`llms.txt`. A module that says its own in `_scheme.ttl` keeps that.

The `url` may be left out, as in `title: For use inside Acme only`. RDF then has the text instead, as `dcterms:rights`.
Where one term comes from is a field of that term: [Sources](../editor/describe-a-term.md#sources).

A data source can say the same of its data. varda takes it from `varda.yaml`, and the source's page shows it.

## Who made it, and how to cite it

Say who made the vocabulary, and since when it exists. A name on the web is an address too, such as an ORCID for a person:

```yaml
creators:
  - name: Example Freight Institute
    url: https://freight.example.com/
  - name: Jane Doe
created: 2019-03-01
```

The home page then has a line to copy, with the year and the number of the last [release](../engineers/releases.md):

> Example Freight Institute and Jane Doe (2026). Acme Logistics (version 1.2.0). https://acme.github.io/logistics/

`contributors` (who helped) and `publisher` (an organization) are written the same way. All of them are public, and stay in the files of
a release, so ask people before you name them. termloom never takes a name from Git by itself.

These facts are in the Turtle and JSON-LD downloads too, as the rules for
[FAIR](https://doi.org/10.1371/journal.pcbi.1009041) vocabularies ask, so that other tools can find, name and trust it:

| Fact | Property | From |
|---|---|---|
| Who made it, who helped, who publishes it | `dcterms:creator`, `dcterms:contributor`, `dcterms:publisher`; without an address `dc:creator` and so on | your settings |
| First made | `dcterms:created` | your settings; a new project has the day it was made |
| Last changed | `dcterms:modified` | the day of the last release, in `CHANGELOG.md` |
| How to cite it | `dcterms:bibliographicCitation` | the line above |
| This version, and the one before | `owl:versionInfo`, `owl:versionIRI`, `owl:priorVersion` | the releases |
| The short name, and how identifiers start | `vann:preferredNamespacePrefix`, `vann:preferredNamespaceUri` | `prefix` and `base_iri` |

They are on the header of the ontology. A module has them as well, without what is only true of the whole: the address of a version, and the
two dates. When a vocabulary has no classes and one module, that module has the dates.

## Follow the changes

People can follow the vocabulary without looking at the website: it has a feed (Atom), which feed readers such as Feedly or
Thunderbird read. Many chat programs can read one too; in Slack, `/feed subscribe` and the feed's address in a channel, when the
Slack app *RSS* is installed.

The addresses are on the **Changes** page: one for everything (`feed.xml`), and one for each module (`m/shipping.xml`). A message in
the feed is one change, with its description and the terms and articles it touched. So write the title of a change for the people who
follow it: "Free time is 5 days now" says more than "Update free-time.ttl".

- The website needs its address in `ontology.yaml` (`site.url`), otherwise it has no feeds.
- When people must sign in to see the website, a feed reader or Slack usually can't read the feed.
- The feed has the last 40 changes. A preview of a proposal has none.

## Building it yourself

```bash
termloom build                                  # into dist/site/
termloom serve                                  # build and open it
termloom build --preview-base origin/main       # a preview of your changes since main
termloom build --full                           # every page again
```

The first build makes every page. After that, `termloom build` into the same folder makes again only
the pages a change may affect: the pages of what changed, of what it mentions, and the pages that show
any of those. A big vocabulary is quick to rebuild: at 20,000 terms the first build takes about a
minute, a build after changing one term under 30 seconds. termloom keeps what it needs for this in
`.termloom/cache/` in the project, which Git ignores. A change to `ontology.yaml`, the review
campaigns or termloom itself makes every page again; so does `--full`.

## How big it can get

GitHub Pages publishes at most [1 GB](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits),
the website and its previews together. With 5,000 terms, 2,000 classes and 1,000 properties the website is about
220 MB, and a preview of a small change about 35 MB. `termloom build` warns when the website alone is over
600 MB.

GitHub also limits how fast a workflow may publish. termloom waits when GitHub asks it to, at most 20 minutes, and
says so in the workflow's log. This matters mostly for the first time a very big website is published.

## When publishing fails

Run `termloom doctor`. The usual cause in companies is a branch rule that doesn't let workflows
update the `gh-pages` branch; [Company GitHub](../admins/company-github.md#branch-rules-rulesets)
explains the options.
