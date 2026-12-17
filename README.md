# GoLingo Marketplace

Static GitHub Pages storefront for downloadable language courses. Browse by target language or language pair, preview a sample, pay through Stripe, and open the downloaded course file in GoLingo.

## Run locally

Run the local server from this repository.

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Open [the local storefront](http://127.0.0.1:4173/). The storefront reads the GoLingo catalog API. Use a mock or a Stripe test backend for local checkout testing.

## Storefront research

- The previous storefront used the Video Vault name and treated each listing title as its language pair. The live catalog returned 10 listings in five language pairs on December 16, 2026. Several titles repeat. The redesign uses the course data to show language direction, sample text, lesson count, and price on each card.
- Domestika exposes product metadata alongside filters. Maven supports both browse-by-category and keyword discovery. GoLingo uses language chips, keeps the exact pair filter, and searches titles, languages, and sample text. [Domestika course catalog](https://www.domestika.org/en/courses) · [Maven course discovery](https://help.maven.com/en/articles/13228393-understanding-maven-s-course-discovery-system)
- Rocket Spanish presents options by proficiency and practical use. GoLingo's current catalog gives enough data to compare lesson counts and preview an example. The Featured order leads with a substantial course from each available language. [Rocket Spanish courses](https://www.rocketlanguages.com/spanish/courses)
- Buyers download a course file and import it into GoLingo. The storefront explains the paid app subscription requirement before checkout, and the cancel page returns buyers to their saved cart. [GoLingo on the App Store](https://apps.apple.com/us/app/golingo-ai-language-learning/id1194977025)

## Payment and downloads

The public catalog returns summaries, short text samples, and prices. Checkout uses course prices from DynamoDB and binds the selected courses to the Stripe session. The download page displays purchase details only after Stripe confirms payment. The server verifies the session and purchased course again before releasing each file. [Stripe checkout fulfillment](https://docs.stripe.com/checkout/fulfillment.md?ui=full-page)

The AWS Lambda handlers and fulfillment tests are in [backend](backend/README.md).

<details>
<summary>Image generation prompts</summary>

The built-in image generation tool created the storefront photograph and four language covers. Course previews display merchant-supplied imagery when available, and course cards use it when it fits the wide layout.

- [marketplace-hero.webp](assets/marketplace-hero.webp)

  > Use case: photorealistic-natural. Website hero photography for a premium language-course marketplace. Landscape 3:2 full-bleed editorial travel photo. In a beautiful neighborhood café on a Parisian street, show two young adult friends, a dark-haired East Asian woman and a curly-haired brown-skinned man, talking naturally and smiling over two small ceramic coffees. Seated rather than posing for camera, candid three-quarter shot at table level. Position their faces near center-right, the tabletop at bottom, and a darker café window frame plus street foliage along the left edge. Café open onto an old city street, soft sun on skin and old adobe walls, plum and rust textiles, warm honey tones with olive accents. Thoughtful travel magazine art direction, subtle analogue grain, warm afternoon backlight, visible depth. Sharp subjects with natural faces and hands. This will be cropped in a wide website panel. Single seamless photograph, no writing, signage, logos, watermarks, borders, or graphic overlays.

- [course-spanish.webp](assets/course-spanish.webp)

  > Use case: photorealistic-natural. Original 16:9 landscape editorial travel photograph for a Spanish language course cover. A sunlit neighborhood street in central Mexico City with a deep terracotta-orange stucco corner building, warm yellow accents, a sidewalk coffee stall and a few tiny naturally candid locals in the distance, some plants and a vivid sliver of blue sky. Focus on the beautiful architectural street scene and local atmosphere with a strong visual center. Warm midsummer sun, refined natural 35mm film palette, soft grain. No readable text, lettering, logos, watermarks or graphic elements. Clean edge-to-edge composition, designed to crop safely into a 2.2:1 card.

- [course-french.webp](assets/course-french.webp)

  > Use case: photorealistic-natural. Original 16:9 landscape editorial travel photo for a French language course cover. Authentic Paris street in the early morning, warm historic pale-stone façades and a classic deep burgundy café awning, two or three rattan bistro chairs and tables on the sidewalk in the front, soft honey light on the building. Tight human-scale composition with visual interest across the center horizontal band, refined warm 35mm travel magazine film colors. No readable text, logos, signage or watermarks. Full bleed photo, designed to crop safely into a 2.2:1 card.

- [course-japanese.webp](assets/course-japanese.webp)

  > Use case: photorealistic-natural. Original 16:9 landscape editorial travel photo for a Japanese language course cover. A quiet Kyoto alley early in the evening, historic dark wooden machiya storefronts, warm amber paper lanterns, gentle mountain slate dusk in the sky and soft cherry blossom branches entering from the upper right. Authentic travel magazine photography, realistic colors and subtle grain, main detail in center band, full bleed. No readable text, lettering, logos or watermarks. Designed to crop safely into a 2.2:1 card.

- [course-english.webp](assets/course-english.webp)

  > Use case: photorealistic-natural. Original 16:9 landscape editorial travel photo for an English-language course cover. A street in London with a classic dark teal shopfront and a passing red double-decker bus glimpsed toward the right, historic light stone façades, soft overcast daylight, pedestrians small in frame, close human-scale editorial street photography with warm natural color. Focal detail across the middle band. No readable text, logos, words or watermarks. Full bleed, designed to crop safely into a 2.2:1 card.

</details>
