# Color Wars Cast: economics

## 1. What one viewer costs

Where the numbers come from: Langfuse project `color-wars-cast`, session (broadcast) ids `2d8e0320-f065-49f0-85a7-366919d6ab14` (Puck) and `39126654-7788-4eff-b590-28424414162d` (Fenrir).
Game: `r01-s01` (red `Bot 4` vs blue `Bot 1`). Voice: `Puck`. Persona: `Squared`.

| Number                                   | Value   | Where I found it                                                             |
| ---------------------------------------- | ------- | ---------------------------------------------------------------------------- |
| Lines in the broadcast                   | 19      | Langfuse: 19 generations in the trace                                        |
| Cost per line (average)                  | $0.0102 | Langfuse: trace cost $0.194296 / 19 lines                                    |
| Cost per game (one 2-minute broadcast)   | $0.1943 | Langfuse: the trace's total cost, $0.194296                                  |
| Latency (update to first audio, average) | 993 ms  | Langfuse: the average latency of the 19 generations                          |
| Audio seconds per game                   | 152.6 s | Langfuse metadata `audioSeconds`, added up for the 19 lines                  |
| Cost per viewer-hour                     | $4.29   | $0.194296 x (60 / 2.72 minutes). The broadcast lasted 2 min 43 s in Langfuse |

Which part costs the most: text in, audio in, text out (thinking) or audio out?
Audio in costs the most: 38,335 audio tokens in, $0.115 of the $0.194 (59%). Audio out is next with $0.047 (24%), then text in $0.021 (11%) and thinking $0.011 (6%). The model hears its own past lines again on every turn, so each line costs more than the one before: $0.0057 for the first line, $0.0172 for the last.

## 2. Two voices or two personas

I compared: two voices, Puck and Fenrir, with the same persona (Squared), on the same game (`r01-s01`).

|                               | Option A: Puck                                         | Option B: Fenrir                                                                                                                                              |
| ----------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Cost per game                 | $0.1943                                                | $0.1668                                                                                                                                                       |
| Cost per line                 | $0.0102                                                | $0.0104                                                                                                                                                       |
| Audio seconds per game        | 152.6                                                  | 147.3                                                                                                                                                         |
| Latency (average)             | 993 ms                                                 | 1,014 ms                                                                                                                                                      |
| Which sounded better, and why | Puck. It sounded more natural and easier to listen to. | Fenrir sounds unnatural. Most people do not sound that enthusiastic all the time, and I don't like how its tone stays the same the whole time. It is uncanny. |

Which is cheaper? Which is better? Is the better one worth its cost?
Fenrir was cheaper: $0.1668 a game against $0.1943, 14% less. Its lines were longer (9.2 s against 8.0 s), so it said 16 lines instead of 19, and a line costs about the same with either voice (1 cent). Puck sounded better, and it is worth the extra 2.7 cents a game ($4.29 against $3.90 per viewer-hour), because a voice people like listening to is the product.

## 3. My price

Model (pick one): subscription.

|                                       | Value           |
| ------------------------------------- | --------------- |
| Price                                 | $9.99 per month |
| Cost to serve that unit               | $4.29           |
| Gross margin = (price - cost) / price | 57%             |

How I worked out the cost of one unit:
A subscriber watches about 1 hour a month, about 22 games. 1 hour x $4.29 per viewer-hour = $4.29 a month. Margin: ($9.99 - $4.29) / $9.99 = 57%.

Why a customer would pay this price:
Players want to watch their games again with a commentator who explains every swing as it happens. $9.99 a month is the price of a basic streaming plan.

## 4. One residual risk

Heavy viewers. My price assumes 1 hour of viewing a month, but every viewer opens their own live session, so my cost grows with each hour watched. A subscriber who watches more than 2.3 hours a month (about 51 games) costs me more than the $9.99 they pay. To stop that, I would cap the plan at 2 hours a month, which still costs me less than $9.99 ($8.58), sell extra games at $0.50 each, and check the cost per subscriber in Langfuse every week.
