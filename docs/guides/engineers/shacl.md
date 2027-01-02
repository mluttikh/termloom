# Write SHACL rules

*For ontology engineers, in the project's files.*

Besides termloom's built-in [rules](../../reference/validation-rules.md), every project checks its terms
against the [SHACL](https://www.w3.org/TR/shacl/) rules in `shapes/`. `termloom init` puts six there:
every term needs a name, a definition, a module and a status, and has one definition and one scope note per
language (warnings). Add your own for your conventions. The editor's form follows the rules about how many
of a field a term has: see [Rules for terms](../stewards/rules-for-terms.md).

## The message is the rule

People see a rule's `sh:message`, after the term's name:

```text
WARNING  Roasted bean (rst:roasted-bean): has no definition yet.
```

So write the message as the end of a sentence about the term, in plain words, saying what to do.

## Example: definitions of a sensible length

Add to `shapes/vocabulary.ttl`, or a new file in `shapes/`:

```turtle
shapes:ConceptDefinitionLength
    sh:path skos:definition ;
    sh:minLength 20 ;
    sh:maxLength 400 ;
    sh:severity sh:Warning ;
    sh:message "has a very short or very long definition; aim for one or two sentences." .
```

and add it to the term shape's properties:

```turtle
shapes:ConceptShape
    a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    sh:property shapes:ConceptDefinition,
        shapes:ConceptDefinitionLength,
        shapes:ConceptModule,
        shapes:ConceptName,
        shapes:ConceptStatus,
        shapes:OneDefinitionPerLanguage,
        shapes:OneScopeNotePerLanguage .
```

`sh:severity sh:Warning` makes it a warning: reported, but it doesn't block pull requests. Without it a
rule is an error. Use `sh:Info` for hints.

## More examples

**Approved terms need an example:**

```turtle
shapes:ApprovedNeedsExample
    a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    sh:sparql [
        sh:message "is approved but has no example; add one with skos:example." ;
        sh:select """
            PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
            PREFIX adms: <http://www.w3.org/ns/adms#>
            PREFIX admsstatus: <http://purl.org/adms/status/>
            SELECT $this WHERE {
                $this adms:status admsstatus:Completed .
                FILTER NOT EXISTS { $this skos:example ?e }
            }"""
    ] .
```

**A Dutch name for every term**, once you translate:

```turtle
shapes:DutchName
    a sh:NodeShape ;
    sh:targetClass skos:Concept ;
    sh:severity sh:Warning ;
    sh:sparql [
        sh:message "has no Dutch name yet." ;
        sh:select """
            PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
            SELECT $this WHERE {
                FILTER NOT EXISTS { $this skos:prefLabel ?l . FILTER(lang(?l) = "nl") }
            }"""
    ] .
```

## Checks on data for a class

The rules above check the vocabulary. SHACL is just as useful for the data that uses your ontology:
what a shipment, a roasted bean or an order must contain to be accepted. termloom calls these a
class's **checks on data**, and the [editor](../editor/classes-and-properties.md) edits them
on the class's form (the first one with *Check*, beside *Add*). Each is a sentence, such as *tracking number: exactly 1, text*, which opens on a click:

- the property, and how many values it needs: *at least* and *at most*;
- the class of its values, or the kind of value (text, a number, a date, ...);
- *Limits* on such a value: at least 0, at most 8 characters;
- under *More*: the only values allowed, a pattern the text must match, the message shown when data
  fails, and whether failing refuses the data, warns, or is only noted.

*Start from the rules* drafts the checks from the class's [rules](ontology-rules.md#add-rules) and the
properties meant for it: *exactly 1 Shipper* becomes *at least 1, at most 1, Shipper*, and a weight of
*at least 0* keeps that limit. Rules and
checks look alike but differ. A rule says what is true, and a reasoner draws conclusions from it: a
shipment without a shipper still has one, nobody wrote it down. A check catches data that is
incomplete or wrong.

The editor saves them as a node shape with `sh:targetClass`, in `shapes/<Class>.ttl`, or in the file
that already has the class's node shape:

```turtle
shapes:Shipment
    a sh:NodeShape ;
    sh:targetClass acmeo:Shipment ;
    sh:property [
        sh:path acmeo:trackingNumber ;
        sh:datatype xsd:string ;
        sh:maxCount 1 ;
        sh:message "needs one tracking number such as ACME-1001."@en ;
        sh:minCount 1 ;
        sh:pattern "^ACME-[0-9]+$"
    ] .
```

What the form has no field for (`sh:name`, `sh:uniqueLang`, a path of several steps, ...) is kept as
it is when you save. Write those by hand.

## Try it

```bash
termloom check                                 # the vocabulary, the ontology and its individuals
termloom check --data examples/shipments.ttl   # data against the classes' checks
```

`--data` takes Turtle, JSON-LD, N-Triples or RDF/XML files. The ontology and its individuals are
mixed in, so a check for *Transport mode* accepts `acme:road-transport`, and a check for *Party* accepts a
*Carrier*. Only problems with the things the files describe are reported, in words: *Shipment 12: gross weight
is missing*. A check with its own message (`sh:message`) says that message.

The rules are also published with the website (`downloads/<prefix>-shapes.ttl`) and with every
[release](releases.md), so others can check their data against them. `shapes` in `ontology.yaml` lists
the folders to read.
