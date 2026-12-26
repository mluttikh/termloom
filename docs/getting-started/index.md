# Getting started

termloom is a command-line tool plus a set of GitHub workflows. You use the command line to create a
project and check it; after that, most work happens on GitHub and on the published website.

1. [Install termloom](install.md) on your computer (it needs Python 3.11 or newer).
2. Follow the [tutorial](tutorial/1-create.md): create a small vocabulary, check it, look at its website,
   put it on GitHub, and handle the first feedback. It takes about half an hour. Do you also want classes and
   rules? Its [last part](tutorial/5-ontology.md) makes an ontology of it.
3. Do you also describe data? [Terms and data together](with-data.md) builds a small vocabulary and a small data
   model, and links the two. It takes about twenty minutes.
4. Or first [look at the demo](demo.md): a fictional logistics company's vocabulary, with its
   website, feedback issues and pull requests.

!!! tip "No time for a tutorial?"

    ```bash
    termloom init my-vocabulary --title "My Vocabulary" --base-iri https://data.example.com/def/ --prefix ex
    cd my-vocabulary
    termloom check
    termloom serve
    termloom add-module products --title "Products" --description "What we sell."
    termloom add --module products --label "Bundle" --definition "A product sold as a set of other products."
    termloom guide
    termloom edit
    ```
