# 5. From words to an ontology

Your vocabulary says what the words mean. That is enough when people should use the same words, and you can stop here.
Do you also want to record facts, such as where each batch of beans was grown? Then you make an **ontology**: classes, the
relations between them, and rules. This part takes about twenty minutes, on your own computer. You need parts 1 and 2 for it,
not 3 and 4.

## Ask the guide

<!-- test -->
```bash
termloom guide beans
```

```text
Coffee beans: shared words
--------------------------
  ✓ 1. Purpose            in place     what it covers is written down
  ✓ 2. Words              in place     3 of 3 terms defined
  ✓ 3. Order              in place     3 of 3 terms in a tree, 0 with related terms
```

The guide looks at what is in a module. For shared words these three steps are all there is. An ontology has two more:
*Classes and rules* and *Try it*. [From words to an ontology](../../concepts/pipeline.md) explains all five.

## Start with questions

An ontology is good when it answers the questions it was made for. So write those first, in the words of the people who ask
them. Make the file `questions/beans.yaml`:

```yaml title="questions/beans.yaml"
- question: Which kinds of coffee bean are there?
- question: Which roasted beans are grown in Huila?
- test: No green bean is a roasted bean
```

The first two are [competency questions](../../guides/engineers/competency-questions.md). The last is a
[test card](../../guides/engineers/test-cards.md): a sentence that the ontology must agree with.

Huila is a region, and the vocabulary has no word for that yet. Add it, and also a word that comes up when people talk about
roasted beans:

<!-- test -->
```bash
termloom add --module beans --label "Growing region" \
    --definition "An area where coffee is grown, such as a country or a valley."
termloom add --module beans --label "Roast level" \
    --definition "How dark coffee beans are after roasting, such as light or dark."
termloom guide beans
```

```text
Coffee beans: an ontology
  1. Choose the first classes, from 2 terms that your questions name
       Coffee bean
       Roasted bean
```

The module has questions now, so termloom sees that it is becoming an ontology. You didn't have to set that anywhere.

## Choose the classes

Which terms become a class? Ask of each one: is it **a kind of thing that you record facts about**, one by one? Or is it **a
value**, that you pick from a list?

| Term | Do you record facts about each one? | So it becomes |
| --- | --- | --- |
| Coffee bean, Green bean, Roasted bean | Yes: where they were grown, when they were roasted | a class |
| Growing region | Yes: which country it is in, how high it lies | a class |
| Roast level | No: you only pick *light* or *dark* | it stays a term |

This depends on what you want to know. If the roastery starts to record the temperature for each roast level, that becomes a class
too.

Make the classes. `--term` takes the name and definition from the term, and links the two:

<!-- test -->
```bash
termloom add-class --module beans --term coffee-bean
termloom add-class --module beans --term green-bean --subclass-of "Coffee bean"
termloom add-class --module beans --term roasted-bean --subclass-of "Coffee bean"
termloom add-class --module beans --term growing-region
```

*Subclass of* says that every green bean **is** a coffee bean, always. A broader term says less: it is only the more general
word. That is why termloom doesn't make a subclass of each narrower term by itself.

## Relate them

The question says how the two belong together: beans *are grown in* a region. Make a relation of that verb:

<!-- test -->
```bash
termloom add-property --module beans --label "grown in" \
    --domain "Coffee bean" --range "Growing region" \
    --definition "The region where the beans were grown."
```

The **domain** is the class that has the relation, and the **range** is the class it leads to.

## Say what is always true

The test card says that no green bean is a roasted bean. To you that is obvious, but the ontology doesn't say it yet. As
long as it doesn't, a batch could be both. Open the class in the editor with `termloom edit GreenBean` and choose *Roasted
bean* under **Disjoint with**. Or add the line to the file yourself:

```turtle title="vocab/beans/_ontology/GreenBean.ttl" hl_lines="15"
@prefix adms: <http://www.w3.org/ns/adms#> .
@prefix admsstatus: <http://purl.org/adms/status/> .
@prefix dcterms: <http://purl.org/dc/terms/> .
@prefix owl: <http://www.w3.org/2002/07/owl#> .
@prefix rdfs: <http://www.w3.org/2000/01/rdf-schema#> .
@prefix rst: <https://data.example.com/def/> .
@prefix rsto: <https://data.example.com/def/ontology/> .
@prefix skos: <http://www.w3.org/2004/02/skos/core#> .

rsto:GreenBean
    a owl:Class ;
    rdfs:label "Green bean"@en ;
    skos:definition "A coffee bean that has been dried but not yet roasted."@en ;
    rdfs:subClassOf rsto:CoffeeBean ;
    owl:disjointWith rsto:RoastedBean ;
    adms:status admsstatus:UnderDevelopment ;
    dcterms:subject rst:green-bean ;
    rdfs:isDefinedBy rst:beans .
```

<!-- test -->
```bash
termloom guide beans
```

```text
1 of 2 questions answered, 1 of 1 test card true
    ✓ Which kinds of coffee bean are there?
    – Which roasted beans are grown in Huila? (There is nothing called "huila"
```

The test card is true, and the first question has an answer. For the other one, the guide says what is missing: the
ontology has nothing called Huila yet.

## Try it

The other question needs something to look at. Huila is one particular region, which everybody refers to: an
**individual** in the ontology. The batches of beans are everyday data. They don't belong in the ontology, so put a few examples in
a file beside it.

<!-- test -->
```bash
termloom add-individual --module beans --label "Huila" --type "Growing region" \
    --definition "A department in the south of Colombia."
termloom add-individual --module beans --label "Sidama" --type "Growing region" \
    --definition "A region in the south of Ethiopia."
```

```turtle title="examples/beans.ttl"
@prefix ex: <https://example.org/roastery/> .
@prefix rstid: <https://data.example.com/id/> .
@prefix rsto: <https://data.example.com/def/ontology/> .

ex:batch-17 a rsto:RoastedBean ; rsto:grownIn rstid:huila .
ex:batch-18 a rsto:RoastedBean ; rsto:grownIn rstid:sidama .
```

Tell the question which file to use, and which answer you expect:

```yaml title="questions/beans.yaml" hl_lines="3 4"
- question: Which kinds of coffee bean are there?
- question: Which roasted beans are grown in Huila?
  data: examples/beans.ttl
  expect: [https://example.org/roastery/batch-17]
- test: No green bean is a roasted bean
```

<!-- test -->
```bash
termloom guide beans
termloom check
```

```text
2 of 2 questions answered, 1 of 1 test card true
    ✓ Which roasted beans are grown in Huila?
Validation passed. No problems found.
```

termloom read the question, wrote the query and found batch 17. From now on every `check` asks both questions again, also on
GitHub. If somebody later changes the ontology so that it can't answer them, you hear it before the change is published.

!!! tip "The same in the editor"

    Run `termloom edit` and open the module. *What to do next* on its page has the same tasks, with buttons to make a class or a
    relation where the question stands.

## Where you are now

The guide still names one task: *Growing region* and *Roast level* have no link to another term. If they don't
need one, leave them as they are. The steps are never locked, and new questions will bring you back to new words.

- [Build an ontology](../../guides/engineers/ontology.md) goes on with this project: values, rules, full definitions and keys.
- [The building blocks of an ontology](../../concepts/building-blocks.md) explains each word, with its formal definition.
- [Terms and data together](../with-data.md) links a vocabulary to the tables that hold your data.
