# How does a study card appear here?

This page shows the small connection between a study's files and the cards on the ReVISit landing page.

## The global config lists studies

The file `public/global.json` controls which studies appear on the landing page. Its `configsList` is the ordered list of study IDs. For each ID, the `configs` object points to that study's config file. Here, the ID `tutorial-start-config` points to `tutorial-start-config/config.json`.

## A study config provides the card and the study

The study config lives at `public/tutorial-start-config/config.json`. Its `studyMetadata.title` and `studyMetadata.description` provide the card's title and description. The same file also defines the study's interface and sequence. This example has one sequence step: this introduction.

To add another study, create a folder under `public/` with a `config.json`, then add its ID and config path to `public/global.json`. The ID connects the landing-page card to the study config.

## Why this card is visible here

In the ReVISit project, this card is listed in the **Tutorials** section. New template projects register it as a regular study so it appears immediately on the landing page. The template's sync workflow keeps that starter card registered while updating its config to the current schema.
