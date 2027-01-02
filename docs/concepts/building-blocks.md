# The building blocks of an ontology

This page explains the words you meet when you write a vocabulary or an ontology: what each means, when to use it and when not,
the mistake to watch for, and its formal definition. The question mark beside a word in the editor says the same in short, and
*Read more* there leads here.

You need no knowledge beforehand. If you do know the standards, the formal definitions say exactly what termloom writes. If you come from
databases, open *Compared with a database* at a word: some look alike and work differently. The examples are of a company that transports goods.

## One idea behind all of it

**An ontology says what is true, and conclusions follow from it.** It is not a list of requirements that data must meet.

Say that every shipment has a shipper, and that ACME-1001 is a shipment. Then ACME-1001 has a shipper, also when nobody wrote down who. A
program that draws such conclusions is called a *reasoner*. termloom has [one of its own](../guides/engineers/reasoner.md) and
uses it while you edit.

To find data that is incomplete or wrong there is something separate: [checks on data](../guides/engineers/shacl.md#checks-on-data-for-a-class).

The standards behind it are [SKOS](https://www.w3.org/TR/skos-reference/) for terms, and [RDF Schema](https://www.w3.org/TR/rdf-schema/)
and [OWL 2](https://www.w3.org/TR/owl2-overview/) for classes and properties.

## Terms

### Broader term

A more general term, and no more than that. It doesn't say that every one of these is also one of those.

*Transport mode* is broader than *Road transport*. The link puts terms in a tree, so that people find them and see them in their
context. It says how the *terms* relate, not what is true of the *things*. *Delivery* is broader than *Proof of
delivery*, but a proof of delivery is a document and not a delivery.

**Use it** for the more general term that somebody would look under first. A term can have more than one.

**The mistake to watch for** is to read it as *is a* and to build data on that. If every one of these really is one of those,
and data needs to know, make classes for both and use [Subclass of](#subclass-of).

**How to do it:** [Terms and classes](terms-and-classes.md) compares the two trees.

!!! abstract "Formal definition: `skos:broader`"

    ```turtle
    acme:road-transport skos:broader acme:transport-mode .
    ```

    In SKOS, `A skos:broader B` means that B is the broader one. It doesn't carry over: from A broader B and B broader
    C it does not follow that A has the broader term C. For that there is `skos:broaderTransitive`, of which `skos:broader` is a
    sub-property. Two terms that are linked this way, directly or through others, can't also be `skos:related`.

    The standard: [SKOS, semantic relations](https://www.w3.org/TR/skos-reference/#semantic-relations).

??? note "Compared with a database"

    A parent category in a table of categories. Such a parent often means *is a*; a broader term doesn't promise that.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Broader%20term&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Related term

Another term that a reader may want to see too, in another branch of the tree. The link works both ways, and doesn't say how the two are connected.

*Container* is related to *Sea transport*. Somebody who looks up the one often needs the other, but neither is a kind of the other. You
write the link at one of the two, and it shows at both.

**Use it** to lead a reader further, and sparingly: three good ones help, and twenty are a list that nobody reads. For two terms in one
branch, such as *Parcel* and *Shipping unit*, there is already the [broader term](#broader-term).

**The mistake to watch for** is to put a fact in it that data needs. *Shipment* is related to *Carrier*, but that doesn't say that a carrier
transports a shipment, or how many carriers there are. Say that in the ontology, with a property such as *has carrier*.

**How to do it:** [Add a term](../guides/editor/add-a-term.md). An empty field is beside *Add*, below the form.

!!! abstract "Formal definition: `skos:related`"

    ```turtle
    acme:container skos:related acme:sea-transport .
    ```

    - It is *symmetric*: from A related to B follows B related to A.
    - It is not *transitive*: from A related to B, and B related to C, nothing follows about A and C.
    - Two terms can't be related when one is above the other in the tree, directly or through others (`skos:broaderTransitive`). termloom
      [warns about it](../reference/validation-rules.md#related-and-broader).

    The standard: [SKOS, semantic relations](https://www.w3.org/TR/skos-reference/#semantic-relations).

??? note "Compared with a database"

    A *see also* between two articles, and not a foreign key: it has no name, no direction and no number.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Related%20term&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Codes

What systems and data store for this term. Each code belongs to a code system, so two systems can use the same code for different things.

*Road transport* has the code `ROAD` in the code system *Transport codes*. People read the name; systems store the code. A
name can change or be translated, and the code stays.

**Use it** when data holds something short instead of the name. The codes of the terms below *Transport mode* are together the
list of values that a data field may hold.

**The mistake to watch for** is to give the code of a retired term to a new one. Old data then changes its
meaning, and nobody notices. Deprecate the old term, let it keep its code, and choose a new code for the new term.

**How to do it:** [Codes](../guides/editor/describe-a-term.md#codes) in the editor's guide.

!!! abstract "Formal definition: `skos:notation`"

    ```turtle
    acme:road-transport skos:notation "ROAD"^^acme:transport-codes .
    ```

    A notation is a literal, and its datatype is the code system. SKOS has no rule that forbids two concepts to share a notation; it
    only calls it a convention that they don't within one concept scheme. termloom does check it, within each code system.

    The standard: [SKOS, notations](https://www.w3.org/TR/skos-reference/#notations).

??? note "Compared with a database"

    The values of an enum or a code table, together with the name and the definition that such a table often lacks.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Codes&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Links to other vocabularies

The same meaning elsewhere, or nearly the same. Same as carries over from one vocabulary to the next. When in doubt, choose Close match.

A customs office has a vocabulary too, with a concept *Road*. Link our *Road transport* to it, and data that was described with either of the
two can be read together. The question is how much the link promises:

| On the form | It says | Choose it when |
| --- | --- | --- |
| Same as | They mean the same. You can use one for the other everywhere. | You compared both definitions, and also what each leaves out |
| Close match | They are near enough for some uses. | They mostly cover the same things |
| Broader match, Narrower match | The other one is more general, or more specific. | One clearly contains the other |
| Related match | It is worth a look, like a [related term](#related-term). | Nothing stronger is true |

**The mistake to watch for** is *Same as* because the names are the same. It carries over: our *Parcel* is the same as *Package* of a carrier, and their
*Package* is the same as *Postal item* of the post office, which includes letters. From then on a letter is a parcel for us as well. Nobody
wrote that down, and no single link looks wrong. A close match stops after one step.

**How to do it:** [Link terms to other vocabularies](../guides/editor/link-vocabularies.md).

!!! abstract "Formal definition: `skos:exactMatch`, `skos:closeMatch`"

    ```turtle
    acme:road-transport skos:exactMatch <https://customs.example.org/modes/road> .
    ```

    - `skos:exactMatch` is *symmetric* and *transitive*, and every exact match is also a close match.
    - `skos:closeMatch` is symmetric, and on purpose not transitive.
    - An exact match can't also be a broader, narrower or related match. termloom reports that as
      [an error](../reference/validation-rules.md#mapping-clash).
    - None of them says that the two are one thing, as `owl:sameAs` does. They stay two concepts, each with its own names and definition.

    The standard: [SKOS, mapping properties](https://www.w3.org/TR/skos-reference/#mapping).

??? note "Compared with a database"

    A translation table between the codes of two systems. Such a table seldom says whether a pair is exact or only near enough; here you do.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Links%20to%20other%20vocabularies&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

## Classes

### Class

A set of things, such as all shipments. One thing can be in several classes at once, unless you say that they never overlap.

The class *Shipment* is the set of all shipments, also those that nobody has written down. Its members are the
shipments themselves, such as ACME-1001. The *term* Shipment is the word and its meaning; the class is what you use to say
what is true of the things.

Speedy Freight is a carrier. When it sends a parcel of its own, it is a shipper too. It is one company, in two classes,
and that is normal.

**Use it** for a kind of thing about which you want to say more: what every one has, or how it relates to others. Many terms
need no class.

**The mistake to watch for** is to expect that two classes with different names have different members. Nothing says so until you
do: see [Disjoint with](#disjoint-with).

**How to do it:** [Add classes for your terms](../guides/engineers/ontology.md#add-classes-for-your-terms).

!!! abstract "Formal definition: `owl:Class`"

    ```turtle
    acmeo:Shipment a owl:Class .
    ```

    A class stands for a set of individuals. Two classes can have exactly the same members and still be two classes. Every class is a
    subclass of `owl:Thing`, the set of everything, and `owl:Nothing` is the empty set. A class that can never have members is
    called *unsatisfiable*; termloom reports it as an error.

    The standard: [OWL 2, classes](https://www.w3.org/TR/owl2-syntax/#Classes).

??? note "Compared with a database"

    An entity in a data model. A row is usually in one table only; a thing can be in many classes at once, and it can exist without anybody storing it.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Class&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Subclass of

Every member of this class is also a member of the broader one, and all its rules hold here too. You can add rules, but not switch one off.

<div class="picture">
--8<-- "docs/assets/pictures/subclass-of.svg"
</div>

*Road shipment* is a subclass of *Shipment*. Read it as a sentence: **every** road shipment **is a** shipment. If that
sentence isn't always true, it isn't a subclass.

You say only that ACME-1001 is a road shipment. It follows that it is a shipment, with everything that is true of shipments:
it has exactly one shipper and exactly one consignee.

**Use it** for a kind that stays that kind, and that you want to say something more about. A road shipment has a truck;
a sea shipment has a vessel.

**Don't use it** for these, which look like it:

| What you have | Why it isn't a subclass | What to do |
| --- | --- | --- |
| A pallet in a shipment | It is a *part*. A pallet is not a shipment. | A property, such as *contains unit* |
| A delayed shipment | It is a *state*, which passes. | A property, such as *status* |
| Speedy Freight, a carrier | It is *one thing*, not a kind of thing. | An [individual](../guides/engineers/ontology-rules.md#add-individuals) of the class *Carrier* |
| A narrower term in the vocabulary | *Narrower* doesn't promise *is a*: see [Broader term](#broader-term). | Nothing: the two trees may differ |

**The mistake to watch for** is an exception. Say that some shipments go back empty and have no consignee. You
add the class *Empty return* below *Shipment*, with the rule *has consignee: at most 0*. That doesn't switch off the rule
of *Shipment*. Both hold, and nothing can meet both:

```text
ERROR    Empty return (acmeo:EmptyReturn): can never have members: has consignee must have at least 1 Consignee (from Shipment), and at most 0.
```

To repair it, move the rule down. *Shipment* keeps only what is true of all shipments, and a new subclass *Delivery
shipment*, beside *Empty return*, gets the rule about the consignee.

**How to do it:** *Subclass of* on the class's form, or [`termloom add class --subclass-of`](../guides/engineers/ontology.md#add-classes-for-your-terms).

!!! abstract "Formal definition: `rdfs:subClassOf`"

    ```turtle
    acmeo:RoadShipment rdfs:subClassOf acmeo:Shipment .
    ```

    - **In logic:** RoadShipment ⊑ Shipment, or: for every *x*, if RoadShipment(*x*) then Shipment(*x*).
    - **As sets:** the members of *Road shipment* are a subset of those of *Shipment*. They may be the same set, so a subclass
      need not be smaller.
    - It carries over: a subclass of a subclass is a subclass. Every class is a subclass of itself.

    The standard: [OWL 2, subclass axioms](https://www.w3.org/TR/owl2-syntax/#Subclass_Axioms) and [RDF Schema](https://www.w3.org/TR/rdf-schema/#ch_subclassof).

??? note "Compared with a database"

    A subtype, often a table of its own, with a row in both tables. Here nothing is stored twice; the second fact follows from the first.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Subclass%20of&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Disjoint with

Nothing can be a member of both classes. As long as you don't say this, they may overlap.

<div class="picture">
--8<-- "docs/assets/pictures/disjoint-with.svg"
</div>

*Pallet*, *Container* and *Parcel* never overlap: one shipping unit is never two of these. That seems too obvious to say,
but a reasoner knows only what you wrote down. Without it, a unit that is entered as a pallet and as a parcel is
simply both.

**Use it** for classes side by side that people or systems mix up. It is what lets a reasoner find a contradiction at
all, so a few well-chosen ones make every other check stronger.

**The mistake to watch for** is to say it of roles. *Carrier* and *Shipper* look like two different things, but one company can be both.
Ask: could one single thing ever be both, even for a day? Then they aren't disjoint.

**How to do it:** [Keys, and kinds without overlap](../guides/engineers/ontology-rules.md#keys-and-kinds-without-overlap).

!!! abstract "Formal definition: `owl:disjointWith`"

    ```turtle
    [] a owl:AllDisjointClasses ;
        owl:members ( acmeo:Pallet acmeo:Container acmeo:Parcel ) .
    ```

    - **In logic:** Pallet ⊓ Parcel ⊑ ⊥, or: there is no *x* with Pallet(*x*) and Parcel(*x*).
    - **As sets:** the two have no member in common.
    - For two classes there is `owl:disjointWith`. *Disjoint union of* (`owl:disjointUnionOf`) says more: the kinds don't overlap,
      *and* together they are the whole class.

    The standard: [OWL 2, disjoint classes](https://www.w3.org/TR/owl2-syntax/#Disjoint_Classes).

??? note "Compared with a database"

    A constraint that a row is one type or the other. There, a separate table for each type often keeps them apart by itself; here nothing does.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Disjoint%20with&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Full definition

What makes something a member. Whatever fits the definition is one, even if nobody said so.

<div class="picture">
--8<-- "docs/assets/pictures/full-definition.svg"
</div>

*Road shipment* is defined as: a shipment that uses the transport mode *Road transport*. It works in both directions. Every road shipment
is a shipment that goes by road, and every shipment that goes by road is a road shipment. So when the data says only that ACME-1002 is a
shipment and goes by road, a reasoner adds that it is a road shipment. A [rule](#rules) works in one direction only.

**Use it** when you can say completely what makes something a member. For most classes you can't, and then rules are enough.

**The mistake to watch for** is a definition that is too wide. Define *Express shipment* as "a shipment that has a carrier", and every
shipment with a carrier is an express one. Try the sentence the other way round: is *everything* that fits really one?

**How to do it:** [Full definitions](../guides/engineers/ontology-rules.md#full-definitions).

!!! abstract "Formal definition: `owl:equivalentClass`"

    ```turtle
    acmeo:RoadShipment owl:equivalentClass [
        a owl:Class ;
        owl:intersectionOf (
            acmeo:Shipment
            [ a owl:Restriction ; owl:onProperty acmeo:usesTransportMode ; owl:hasValue acme:road-transport ]
        )
    ] .
    ```

    - **In logic:** RoadShipment ≡ Shipment ⊓ ∃usesTransportMode.{roadTransport}
    - **As sets:** the two have exactly the same members.
    - A rule gives a *necessary* condition; a full definition gives conditions that are *necessary and sufficient*. A class with one is
      often called a *defined class*, and one without a *primitive class*.

    The standard: [OWL 2, equivalent classes](https://www.w3.org/TR/owl2-syntax/#Equivalent_Classes).

??? note "Compared with a database"

    A saved query, or a view, that selects members. The result isn't a list on the side: each thing that fits really is a member, and all other rules of the class then hold for it.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Full%20definition&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Rules

What is true of every member. To a reasoner, a missing value is not an error, only something not known yet. Checks on data do report it.

A rule says what is true of every member of a class: *Every Shipment: has shipper: exactly 1 Shipper*. It is knowledge about
shipments, and not a test of your data. The difference shows when the data and the rule don't match:

| Shipment | Shipper in the data | A reasoner, from the rule | A [check on data](../guides/engineers/shacl.md#checks-on-data-for-a-class) |
| --- | --- | --- | --- |
| ACME-1001 | Rotterdam | Fine. | Fine. |
| ACME-1002 | *(none)* | It has a shipper. Nobody wrote down which. | *Shipment ACME-1002: needs exactly one shipper.* |
| ACME-1003 | Rotterdam, R'dam | The two are one and the same shipper, under two names. | *Shipment ACME-1003: needs exactly one shipper.* |

The reasoner assumes that the data is never complete, and that one thing can have two names. That is right for
knowledge from many sources, and useless for finding what somebody forgot to fill in. (The conclusion about ACME-1003 takes a
[full reasoner](../guides/engineers/reasoner.md#a-full-owl-reasoner); termloom's own doesn't count.)

**Use a rule** to say what the thing *is*, for everybody who uses the ontology. **Use a check on data** to say what your data must
hold to be accepted. The class's form has the checks just below the rules, and *Start from the rules* fills them in for you.
Often you want both.

**The mistake to watch for** is to add only the rule, and then to wait for errors about incomplete data. They never
come. Add the check too, and try it on a file:

```bash
termloom check --data examples/shipments.ttl
```

**Watch out for *only*.** It is also true of a member that has none: see [At least one and only](#at-least-one-and-only).

**How to do it:** [Add rules](../guides/engineers/ontology-rules.md#add-rules), and [checks on data](../guides/engineers/shacl.md#checks-on-data-for-a-class).

!!! abstract "Formal definition: `owl:Restriction`"

    ```turtle
    acmeo:Shipment rdfs:subClassOf [
        a owl:Restriction ;
        owl:onProperty acmeo:hasShipper ;
        owl:qualifiedCardinality "1"^^xsd:nonNegativeInteger ;
        owl:onClass acmeo:Shipper
    ] .
    ```

    A restriction is itself a class, without a name: everything that has exactly one shipper. The rule says that *Shipment* is a
    subclass of it.

    | On the form | In OWL | In logic | Which things |
    | --- | --- | --- | --- |
    | at least one | `owl:someValuesFrom` | ∃P.C | Linked by P to one or more members of C |
    | only | `owl:allValuesFrom` | ∀P.C | Linked by P to members of C only, or to nothing |
    | exactly *n* | `owl:qualifiedCardinality` | =*n* P.C | Linked by P to *n* different members of C |
    | at least *n* | `owl:minQualifiedCardinality` | ≥*n* P.C | To *n* or more |
    | at most *n* | `owl:maxQualifiedCardinality` | ≤*n* P.C | To *n* or fewer |
    | is | `owl:hasValue` | ∃P.{a} | Linked by P to this one thing |
    | itself | `owl:hasSelf` | ∃P.Self | Linked by P to itself |

    That missing facts are not false is the *open-world assumption*. That two names can be one thing means that OWL makes no
    *unique name assumption*; say `owl:differentFrom` when two things surely differ.

    The standard: [OWL 2, class expressions](https://www.w3.org/TR/owl2-syntax/#Class_Expressions).

??? note "Compared with a database"

    A column that can't be empty, or a foreign key that must be filled. Those refuse the row. A rule refuses nothing; a check on data comes closest to them.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Rules&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### At least one and only

At least one says that there is one. Only says what kind they are, if there are any: it is also true of something that has none.

Take pallets, and the property *carries*. Whether each rule is true of a pallet depends on what is on it:

| On the pallet | carries: at least one Parcel | carries: only Parcel |
| --- | --- | --- |
| ![](../assets/pictures/pallet-parcels.svg) Three parcels | True | True |
| ![](../assets/pictures/pallet-parcels-and-drum.svg) Two parcels and a drum | True | **Not true** |
| ![](../assets/pictures/pallet-drum.svg) A drum | Not true | Not true |
| ![](../assets/pictures/pallet-empty.svg) Nothing | Not true | **True** |

The last line surprises nearly everybody. *Only Parcel* forbids everything that isn't a parcel, and an empty pallet has nothing that
is forbidden.

**Use *at least one*** to say that something is there, and ***only*** to say that nothing else may be there. If you mean both, make two rules. That
is common: *carries: at least one Parcel* and *carries: only Parcel*.

**The mistake to watch for** is *only* by itself. Define *Parcel pallet* as "a pallet that carries only parcels", and every empty pallet is one. The
editor says it below the rule: *That is also true of one that has none.*

**From your data, a reasoner seldom concludes an *only*.** You wrote down three parcels, but perhaps there is something else on the
pallet that nobody wrote down. An *at least one* does follow, from the first parcel.

**How to do it:** [Add rules](../guides/engineers/ontology-rules.md#add-rules).

!!! abstract "Formal definition: `owl:someValuesFrom`, `owl:allValuesFrom`"

    ```turtle
    acmeo:ParcelPallet rdfs:subClassOf
        [ a owl:Restriction ; owl:onProperty acmeo:carries ; owl:someValuesFrom acmeo:Parcel ] ,
        [ a owl:Restriction ; owl:onProperty acmeo:carries ; owl:allValuesFrom acmeo:Parcel ] .
    ```

    | | In logic | Of a thing *x* |
    | --- | --- | --- |
    | at least one | ∃carries.Parcel | There is a *y* with carries(*x*, *y*) and Parcel(*y*). |
    | only | ∀carries.Parcel | For every *y*: if carries(*x*, *y*) then Parcel(*y*). |

    - They are called the *existential* and the *universal* restriction. Without any *y*, the second is *vacuously true*.
    - The two rules together are known as a *closure*.
    - In Manchester syntax, as in Protégé: `carries some Parcel` and `carries only Parcel`.

    The standard: [OWL 2, existential](https://www.w3.org/TR/owl2-syntax/#Existential_Quantification) and [universal quantification](https://www.w3.org/TR/owl2-syntax/#Universal_Quantification).

??? note "Compared with a database"

    *At least one* is `EXISTS`. *Only* is `NOT EXISTS` with something else, and that too is true of an order without lines. A foreign key is an *only*: it says where a value must come from, and an
    empty one passes.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20At%20least%20one%20and%20only&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### All of, any of, not

All of: each part is true. Any of: one is enough, and more is fine. Not: it surely isn't so; that nobody wrote it down is not enough.

With these you combine classes and rules into a new one, under *Combine…* in a rule or a [full definition](#full-definition):

| In words | Which things |
| --- | --- |
| Pallet **and** carries: at least one Parcel | It is a pallet, and there is a parcel on it |
| Pallet **or** Container | A pallet, or a container, or both if something can be both |
| **not** Pallet | Everything that surely isn't a pallet, so also trucks and companies |

**Use *not* with a class beside it**: "a shipping unit and not a pallet". By itself it holds for nearly everything there is.

**The mistake to watch for** is the *and* of everyday speech. "This truck takes pallets and containers" means that it takes any of the
two. *All of: Pallet, Container* means something that is a pallet and a container at once, and there is no such thing. Ask of one single thing: must it be
both? If not, choose *any of*.

**Watch out for *not* before a group.** *Not (fragile and urgent)* leaves out only what is both. A shipment that is just fragile still fits. To
leave out both kinds, write *not (fragile or urgent)*. In the same way, these two differ:

| Rule | A pallet with a parcel and a drum | An empty pallet |
| --- | --- | --- |
| **not** (carries: at least one Parcel) | Not true: there is a parcel | True |
| carries: at least one (**not** Parcel) | True: the drum | Not true |

**Missing is not *not*.** ACME-1002 has no carrier in the data. A reasoner doesn't conclude that it is a shipment without a carrier, because
there may be one that nobody wrote down. To find those shipments, use a [check on data](../guides/engineers/shacl.md#checks-on-data-for-a-class).

**How to do it:** [Rules and full definitions](../guides/editor/rules-and-definitions.md#rules-and-full-definitions).

!!! abstract "Formal definition: `owl:intersectionOf`, `owl:unionOf`, `owl:complementOf`"

    ```turtle
    [] a owl:Class ;
        owl:intersectionOf ( acmeo:ShippingUnit [ a owl:Class ; owl:complementOf acmeo:Pallet ] ) .
    ```

    | On the form | In logic | As sets |
    | --- | --- | --- |
    | all of | C ⊓ D | The members of both |
    | any of | C ⊔ D | The members of one or the other, or of both |
    | not | ¬C | Everything that isn't a member |

    - ¬(C ⊓ D) ≡ ¬C ⊔ ¬D, and ¬(C ⊔ D) ≡ ¬C ⊓ ¬D (*De Morgan's laws*).
    - ¬∃P.C ≡ ∀P.¬C: *not (at least one Parcel)* says the same as *only (not Parcel)*.
    - A reasoner puts something in ¬C only when it would be a contradiction that it is in C, for example because it is in a class that is
      [disjoint](#disjoint-with) with C.

    The standard: [OWL 2, propositional connectives](https://www.w3.org/TR/owl2-syntax/#Propositional_Connectives_and_Enumeration_of_Individuals).

??? note "Compared with a database"

    `AND`, `OR` and `NOT` in a `WHERE`. There, what isn't stored is taken to be false, so `NOT EXISTS` finds the shipments without a carrier. Here it stays open.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20All%20of%2C%20any%20of%2C%20not&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Keys

Properties that together identify a member. Two things with the same key are not refused: a reasoner concludes that they are one and the same.

The key of *Shipment* is *tracking number*: no two shipments have the same one. If two sources both describe a shipment with
the number ACME-1001, a reasoner concludes that it is one shipment, and puts together what the two say about it.

**Use it** to recognise the same thing in different sources. A key can be several properties together, such as a carrier and
the number that this carrier gives.

**The mistake to watch for** is to expect that a double number is reported. It isn't: the two shipments quietly become one,
with the facts of both mixed together. To find double numbers in your data, look for them there, with a query or a test.

**How to do it:** [Keys, and kinds without overlap](../guides/engineers/ontology-rules.md#keys-and-kinds-without-overlap).

!!! abstract "Formal definition: `owl:hasKey`"

    ```turtle
    acmeo:Shipment owl:hasKey ( acmeo:trackingNumber ) .
    ```

    - **In logic:** for every *x* and *y* that are shipments with the same value for each property of the key, *x* = *y*.
    - It holds only for things that have a name (an IRI), not for a shipment that merely must exist because of a rule.
    - It doesn't say that every shipment has a tracking number, nor that it has only one. Add a [rule](#rules) for that.

    The standard: [OWL 2, keys](https://www.w3.org/TR/owl2-syntax/#Keys).

??? note "Compared with a database"

    A unique key. That refuses the second row; here the second becomes the same thing as the first.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Keys&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

## Properties

### Domain

A conclusion, not a filter. Whatever has this property counts as a member of the class; nothing is refused.

*Has carrier* has the domain *Shipment*. That says what you may conclude: **if** something has a carrier, **then** it is a
shipment. A property doesn't belong to a class. Anything can have it, and the domain tells you what that thing then is.

| Somebody writes down | What follows, with the domain *Shipment* |
| --- | --- |
| ACME-1001 has carrier Speedy Freight. Nobody says what ACME-1001 is. | ACME-1001 is a shipment. |
| Pallet 7 has carrier Speedy Freight. | Pallet 7 is a pallet, and also a shipment. No error. |

**Choose** the class that is true of *everything* that has the property. If several kinds of thing can have it, choose a
class that covers them all, or leave the domain empty. An empty domain is not a mistake: *name* fits shipments, trucks and
companies alike.

**The mistake to watch for** is to make the domain narrower, to say "we use this for road shipments only". It says something else.
Every shipment with a carrier now counts as a road shipment, also this one, which goes by sea:

```mermaid
flowchart LR
  S["ACME-1007<br>goes by sea"] -- has carrier --> C["Oceanic Lines"]
  S -. so it counts as .-> R["Road shipment"]
```

Nothing is refused and nobody gets an error. The editor does warn you before you save, under *What this change does*: *Every
Shipment with "has carrier" now counts as a Road shipment.* To repair it, put the domain back to *Shipment*. If road shipments
must have a carrier, say so at *Road shipment*, with a [rule or a check on data](#rules).

**Two domains mean *and*.** With *Shipment* and *Shipping unit* together, everything with the property counts as both, not as
one of the two.

**How to do it:** [Domain and range](../guides/engineers/ontology.md#domain-and-range).

!!! abstract "Formal definition: `rdfs:domain`"

    ```turtle
    acmeo:hasCarrier rdfs:domain acmeo:Shipment .
    ```

    - **In logic:** ∃hasCarrier.⊤ ⊑ Shipment, or: for every *x* and *y*, if hasCarrier(*x*, *y*) then Shipment(*x*).
    - Several domains are taken together: the thing is a member of the intersection of the classes.
    - When that makes something a member of two [disjoint](#disjoint-with) classes, the ontology and the data contradict each other, and a
      reasoner does report that.

    The standard: [OWL 2, object property domain](https://www.w3.org/TR/owl2-syntax/#Object_Property_Domain) and [RDF Schema](https://www.w3.org/TR/rdf-schema/#ch_domain).

??? note "Compared with a database"

    The table that a column belongs to. Another table simply doesn't have the column; here anything can have the property.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Domain&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Range

A conclusion, not a filter. Whatever this property links to counts as a member of the class; nothing is refused.

*Has carrier* has the range *Carrier*: **if** something is the carrier of a shipment, **then** it is a carrier. It is the
[domain](#domain) seen from the other end, and it works in the same way. Write down that ACME-1001 has the carrier *Warehouse 3*, and
Warehouse 3 is a carrier from then on.

**Choose** the class that is true of everything the property can link to. When it links to parties of all sorts, choose *Party*.

**The mistake to watch for** is to use the range to say what one class needs. *Has carrier* links any shipment to any carrier; that a road
shipment needs a *trucking company* is true of road shipments only. Say it there, with the rule *has carrier: only Trucking company*, and leave the
range at *Carrier*.

**For a value**, such as a weight or a date, the range is a kind of value. That is stricter: a text where a number should be is a
contradiction, because a text can't turn out to be a number.

**How to do it:** [Domain and range](../guides/engineers/ontology.md#domain-and-range).

!!! abstract "Formal definition: `rdfs:range`"

    ```turtle
    acmeo:hasCarrier rdfs:range acmeo:Carrier .
    acmeo:grossWeight rdfs:range xsd:decimal .
    ```

    - **In logic:** ⊤ ⊑ ∀hasCarrier.Carrier, or: for every *x* and *y*, if hasCarrier(*x*, *y*) then Carrier(*y*).
    - Several ranges are taken together, as with domains.
    - For a property with values, the range is a datatype, which can have limits: at least 0, or at most 8 characters.

    The standard: [OWL 2, object property range](https://www.w3.org/TR/owl2-syntax/#Object_Property_Range), [data property range](https://www.w3.org/TR/owl2-syntax/#Data_Property_Range) and [RDF Schema](https://www.w3.org/TR/rdf-schema/#ch_range).

??? note "Compared with a database"

    The table that a foreign key points to. A foreign key refuses what isn't in that table; a range concludes that it belongs there.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Range&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

### Functional

At most one. Two things are not refused: a reasoner concludes that they are one and the same. Two different values do contradict each other.

*Has carrier* is functional: a shipment has at most one carrier. On the form of a relationship you say it under *How many*, and on that of a
value under *Characteristics*. What happens when the data does have two?

| Somebody writes down | What follows |
| --- | --- |
| ACME-1001 has carrier Speedy Freight, and has carrier Oceanic Lines. | Speedy Freight and Oceanic Lines are one company, under two names. No error. |
| The same, and that the two are [different](#individual). | A contradiction. |
| ACME-1001 was shipped on 5 January, and on 6 January. | A contradiction: two dates can't be one date. |

**Use it** when a second one can never be right, for anything that has the property. If it holds for one class only, give that class a rule
instead: *has carrier: at most 1*.

**The mistake to watch for** is to use it to find double entries. The first line of the table gives no error, and from then on everything that is known of
the one carrier also holds for the other. Add a check on data with *at most one*; that does report ACME-1001.

**The other side** is *inverse functional*: no two things have it to the same thing. Two shipments with the same one are then one
shipment. For a value, such as a tracking number, use a [key](#keys).

**How to do it:** [Characteristics](../guides/engineers/ontology.md#characteristics-and-properties-that-follow-from-others), and
[checks on data](../guides/engineers/shacl.md#checks-on-data-for-a-class).

!!! abstract "Formal definition: `owl:FunctionalProperty`"

    ```turtle
    acmeo:hasCarrier a owl:ObjectProperty , owl:FunctionalProperty .
    ```

    - **In logic:** ⊤ ⊑ ≤1 hasCarrier.⊤, or: for every *x*, *y* and *z*, if hasCarrier(*x*, *y*) and hasCarrier(*x*, *z*), then *y* = *z*.
    - It is a function in the mathematical sense, and a partial one: something can have no carrier at all.
    - Inverse functional (`owl:InverseFunctionalProperty`): if hasCarrier(*x*, *z*) and hasCarrier(*y*, *z*), then *x* = *y*.
    - Only a relationship can be inverse functional in OWL 2 DL, the part of OWL that reasoners such as HermiT handle.
    - A property that is transitive or follows from a chain can't be functional there either.

    The standard: [OWL 2, functional object properties](https://www.w3.org/TR/owl2-syntax/#Functional_Object_Properties).

??? note "Compared with a database"

    A column, which holds one value for each row. There is simply no room for a second one. Here there is, and the two are taken to be the same.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Functional&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }

## Individuals

### Individual

One particular thing, such as the carrier Speedy Freight. If there can be several of it, such as euro pallets, it is a class.

Three things that look alike when you talk about who moves the goods:

| What | Is | It says |
| --- | --- | --- |
| *Carrier* | A term | What people mean by the word |
| *Carrier* | A class | What every carrier has in common |
| *Speedy Freight* | An individual | That there is this one carrier |

**Use it** for things that the ontology itself has to name, such as a company or a place that a rule refers to. The shipments of every day are
individuals too, but they belong in your data and not in the ontology.

**Is it only a word in a list?** Then the term can be the value itself: *Transport mode* can say that its values are the terms under
*Transport mode*, and *Road transport* is one without an individual. See [Values of a class](../guides/engineers/ontology-rules.md#values-of-a-class).

**The mistake to watch for** is an individual for what is really a kind. Make *Euro pallet* an individual of *Pallet*, and there is one euro
pallet in the world. You can't say any more that pallet 77 is one. Ask: can I point at two of them? Then it is a class, and here a
[subclass](#subclass-of) of *Pallet*.

**Two names can be one thing.** *Speedy Freight* and *Speedy Freight Ltd* count as perhaps the same company, until you say more. *Same
as* says that they are one, and *Different from* that they surely aren't.

**How to do it:** [Add individuals](../guides/engineers/ontology-rules.md#add-individuals).

!!! abstract "Formal definition: `owl:NamedIndividual`"

    ```turtle
    acmeid:speedy-freight a owl:NamedIndividual , acmeo:Carrier .
    ```

    - **In logic:** Carrier(speedyFreight). A class stands for a set, and an individual for one element of the domain.
    - Without a name it is an *anonymous individual*, a blank node in RDF.
    - OWL makes no *unique name assumption*: two names can stand for one element. `owl:sameAs` says that they do, and `owl:differentFrom` that
      they don't.
    - OWL 2 lets one name be used for a class and an individual (*punning*), but takes them as two separate things. Nothing carries over from the
      one to the other.

    The standard: [OWL 2, named individuals](https://www.w3.org/TR/owl2-syntax/#Named_Individuals) and [class assertions](https://www.w3.org/TR/owl2-syntax/#Class_Assertions).

??? note "Compared with a database"

    A row. A row is in one table, and its key tells it apart from the others; an individual can be in several classes, and another name doesn't make it another thing.

[Not clear?](https://github.com/mluttikh/termloom/issues/new?title=Not%20clear%3A%20Individual&body=What%20did%20you%20want%20to%20know%2C%20and%20what%20was%20unclear%3F%0A%0A){ .not-clear target="_blank" rel="noopener" }
