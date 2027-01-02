# A foundation in the downloads

What others get of a project that is [built on a foundation](../guides/engineers/foundation.md).

## What others get

Your own files name a class of the foundation by its number only, such as `cco:ont00000995`. Others can't read that, so everything that leaves the
project says more:

- **On the website**, the page of a class has *All the way up*: Euro pallet, Pallet, Material Artifact, and so on to *entity*, with the version
  of the foundation.
- **Every RDF download** has the names of the classes that you use and of those above them, and the version. So does the file of one
  class, and the file that [`termloom convert to protege`](../guides/engineers/protege.md) makes. Other tools show *Material Artifact*, also without termloom.

Two more downloads are there only when the project has a foundation:

| File | For whom |
|---|---|
| `<prefix>-with-import.ttl` | Who opens it in Protégé or runs a reasoner, and wants all classes and rules of the foundation. The tool downloads the foundation itself, in the version of your copy |
| `<prefix>-without-foundation.ttl` | Who doesn't use the foundation. Every statement that refers to it is gone. That includes a whole rule when one part refers to it, because half a rule says something else |

```bash
termloom convert to with-import -o logistics.ttl
termloom convert to without-foundation -o logistics.ttl
```

In the second file, a class can lose its only place: *Pallet* isn't a kind of anything there. *Euro pallet* is still a kind of *Pallet*.

## Licenses

BFO and IOF Core have the license [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and the Common Core Ontologies have the BSD 3-Clause
license. Each copy names its makers and its license at the top: leave that there. termloom doesn't publish the copies
on your website, apart from the names above and what the web editor needs to offer their classes.

For another ontology, such as gist or DOLCE, see [Build on other ontologies](../guides/engineers/external.md).
