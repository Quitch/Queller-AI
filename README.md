# Queller AI

> _"Your Queller AI is literally best teacher there is when it comes to pure learning how to play this game, especially \[the\] basics" - B13, Uber rank #2_

Improved AI for [Planetary Annihilation: TITANS](https://planetaryannihilation.com/). This mod is now included in PA.

This mod is a total overhaul of the AI designed to smooth out the difficulty curve, providing more humanlike challenges that are both easier and harder than the vanilla AI. It features complete support for the [Legion Expansion](https://github.com/Legion-Expansion/Legion-Expansion), the [Exiles](https://github.com/NikolaMX/Exiles-Faction), and the [Bug Faction](https://github.com/Ferret-Master/Bug-Faction).

Queller AI requires [AI Bugfixes and Enhancements](https://github.com/Quitch/AI-Bugfixes), [Mod Changelogs](https://github.com/Quitch/Mod-Changelogs), and [Lobby AI Selector](https://github.com/Quitch/Lobby-AI-Selector), which Community Mods installs with it.

You must install [Galactic War Overhaul](https://steamcommunity.com/app/386070/discussions/0/133259956005401439/) if you want Queller AI in your Galactic War.

Please ensure that if you use this work you credit Quitch's Queller AI.

## INSTALLATION

You should download and install this mod via the Planetary Annihilation: TITANS in-game [Community Mods](https://steamcommunity.com/sharedfiles/filedetails/?id=1417396826).

## DIFFICULTY

Queller offers a range of difficulties designed to try and mimic the style of human players at particular levels of play. It does not modify the vanilla difficulties.

### ![Casual badge](./images/badge_level_0_28px.png) Casual

- Economy first opening
- One army
- Techs as soon as possible
- Goes orbital as soon as possible
- Turtles
- Poor troop selection
- Barely scouts
- Doesn't adapt to what the enemy is doing
- Loves fabbers
- Loves static defence/offence
- Poor use of fabbers
- Poor economy handling
- No micro
- Terrible threat assessments

### ![Bronze badge](./images/badge_level_1_28px.png) Bronze

- Factory first opening
- One army
- Techs as soon as possible
- Will go orbital if it can
- Expands slowly
- Poor troop selection
- Barely scouts
- Doesn't adapt to what the enemy is doing
- Loves fabbers
- Loves static defence/offence
- Poor use of fabbers
- Average economy handling
- No micro
- Terrible threat assessments

### ![Silver badge](./images/badge_level_2_28px.png) Silver

- Factory first opening
- Few armies
- Will tech if it can
- Will go orbital if it can
- Expands slowly
- Poor troop selection
- Barely scouts
- Doesn't adapt to what the enemy is doing
- Likes fabbers
- Likes static defence/offence
- Average economy handling
- Average micro
- Poor threat assessments

### ![Gold badge](./images/badge_level_3_28px.png) Gold

- Smart factory first opening
- Many armies
- Will tech if it can
- Will go orbital if it can
- Expands OK
- OK troop selection
- OK scouting
- Some adaption to its opponent's play
- Dislikes fabbers
- Appropriate use of static defence/offence
- Average economy handling
- Average micro
- OK threat assessments

### ![Platinum badge](./images/badge_level_4_28px.png) Platinum

- Smartest factory first opening
- Unlimited armies
- Techs quickly
- Goes orbital smartly
- Expands quickly
- Good troop selection
- Good scouting
- Smartly adapts to its opponent's play
- Good fabber to troop balance
- Appropriate use of static defence/offence
- Good economy handling
- Best micro
- Great threat assessments

### ![Uber badge](./images/badge_level_5_28px.png) Uber

- Smartest factory first opening
- Unlimited armies
- Techs smartly
- Goes orbital smartly
- Expands quickly
- Best troop selection
- Best scouting
- Smartly adapts to its opponent's play
- Good fabber to troop balance
- Appropriate use of static defence/offence
- Best economy handling
- Best micro
- Best threat assessments
- Will use eco bonuses better than other levels
- Selectable subpersonality

## RECOMMENDED DIFFICULTY

Below are recommendations for the difficulty you may wish to start on based on what you set the vanilla AI to or your ladder ranking.

When you need to increase the challenge, but don't want to increase the difficulty, give the AI an eco-boost rather than adding more AIs. Not only will this be better for the sim, but will also stop the problem of there being fewer resources to go around for the AI which in turn makes it easier to beat. Alternatively, put the AI into shared armies.

Comparison between vanilla difficulty and Queller difficulty:

| AI         | Rating |
| ---------- | -----: |
| Uber       |    679 |
| Platinum   |    461 |
| Gold       |    349 |
| Absurd     |    348 |
| Relentless |    266 |
| Hard       |    155 |
| Silver     |      0 |
| Bronze     |   −253 |
| Normal+    |   −405 |
| Normal     |   −674 |
| Casual     |  −1038 |
| Easy       |  −1426 |

These ratings come from an AI-only 1v1 round robin in Planetary Annihilation: TITANS, played on PA build 124743. It covered the six stock AI personalities (Easy to Absurd) and the six Queller AI tiers (Casual to Uber), Queller v5.26.7. There were 1,144 games across 17 ranked-pool maps.

Every pairing played 12 games: 6 maps, with each AI playing once from each start position. A pairing went to a second stage of 22 more games on 11 more maps when neither AI won at least 11 of the first 12. 16 of the 66 pairings needed this. Games ran at 5x sim speed, and a game still running after 60 sim minutes was a draw (18 games).

The ratings are Bradley–Terry ratings on an Elo-style scale, calculated from all games, with a draw counted as half a win for each side. Each AI also gets one extra draw against an opponent of average strength, which pulls the ratings a little towards the middle: without it, Casual and Easy would be about 200 points lower. Silver is set to 0. A 400-point gap means the higher-rated AI is expected to win about 10 games for each 1 it loses, and a 200-point gap about 3 to 1. Gold and Absurd are level: Gold won their 34 games 17 to 15, with 2 draws. Easy won one game in the whole tournament, so its rating is approximate.

Suggestions based on 1v1 ranked position or challenge sought:

| League   | Placement | Difficulty | Eco |
| -------- | --------- | ---------- | --- |
| Bronze   | Low       | Bronze     | 1.0 |
| Bronze   | Mid       | Silver     | 1.0 |
| Bronze   | High      | Gold       | 1.0 |
| Silver   | Low       | Platinum   | 1.0 |
| Silver   | Mid       | Uber       | 1.0 |
| Silver   | High      | Uber       | 1.1 |
| Gold     | Any       | Uber       | 1.2 |
| Platinum | Any       | Uber       | 1.4 |
| Uber     | Any       | Uber       | 1.6 |

Alternatively, trying increasing the local sim speed.

## SUBPERSONALITIES

By default, Queller at Uber level will adapt its play to try and suit the system and the opposition it faces. You can use subpersonalities to customise Queller's game to your liking or help it play better where it's making poor strategy choices.

### 1v1

- Optimised for 1v1 play

### Air

- Builds more air factories

### Bot

- Doesn't build vehicle factories

### Free-For-All

- More cautious about engaging in battle
- Techs earlier
- Avoids antagonistic scouting raids
- Less armies
- More units in armies

### Land

- Uses minimal air factories

### Orbital

- Grows its orbital presence faster

### Platoon

- Less armies
- More units in armies

### Rush

- Techs late
- Slower to enter orbital
- Less likely to build defences

### Tank

- Doesn't build bot factories

### Turtle

- More likely to build defences at its expansions
- More likely to build titans

## MAP NOTES

The spawn the AI starts in and the profile used can make a big difference, even for symmetrical 1v1s. If you find the AI too easy on a map, try a different spawn point for it. And don't use Bedlam, the AI's forces can't pathfind on this map.

Be sure to follow the recommended number of players for any map.

## MODIFYING QUELLER

Documentation for contributors — how PA's AI engine works, and how this mod is built —
is in [docs/](https://github.com/Quitch/Queller-AI/blob/develop/docs/README.md).

## THANKS TO

- Sorian of Uber Entertainment for:
  - making his AI moddable
  - answering my questions
  - taking on suggestions
  - fixing bugs as they come up
  - adding cool new features which make the AI increasingly smart
- wondible for his creation of the [AI Showdown](https://github.com/JustinLove/ai_showdown/) tool
- mikeyh for writing the JavaScript for loading Queller's personalities
- alpha2546 for extensively playtesting Queller during Legion Expansion development
- Everyone who has helped with translations:
  - K-Orthic | Gamax
  - gmase
  - PRoeleert
  - R.O.S.S
  - DeathByDenim
  - River
  - Felix Köhler
  - tunsel
  - omylist
  - IPWIW
  - Fred
  - CmdrEdem
  - something more than human
  - Linus Petersson
  - Spassky
  - Craeox
  - sevmek
  - fera
- PA Inc for including Queller in its professional translation project
