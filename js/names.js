// Every game gets a two-word name, ADJECTIVE NOUN (HAPPY PEACH), like Codenames' rooms: short,
// easy to say over a call, family friendly. Stored lower case with a hyphen: happy-peach.
// Nothing scary or violent; small, cute, food, animal and nature words suit a game named after a baby.
const words = (s) => [...new Set(s.trim().split(/\s+/))];

export const ADJECTIVES = words(`
happy sunny tiny little fluffy cozy sleepy cuddly bouncy sparkly jolly merry cheerful gentle kind calm quiet
soft silky velvet fuzzy snuggly warm bright shiny golden silver rosy pink peachy minty lemony sugary honey
sweet tasty crunchy creamy toasty juicy fresh crisp spicy zesty mellow breezy windy rainy misty snowy frosty
icy dewy cloudy starry moonlit dreamy lucky brave bold clever smart wise curious playful silly funny giggly
wiggly jiggly bubbly dancing singing humming skipping hopping jumping running flying floating gliding
swirly curly wavy round plump chubby speedy zippy quick swift nimble lively peppy perky chipper dapper fancy
grand noble royal proud humble friendly loyal polite lovely pretty cute darling precious charming graceful
elegant simple plain tidy neat spotless glowing glittery twinkly sparkling shimmering gleaming radiant
blooming leafy mossy grassy woolly feathery whiskery spotted striped speckled dotted checkered freckled
rosebud amber coral ivory pearly jade lilac lavender violet scarlet crimson azure teal turquoise indigo
cherry apple berry plummy mango melony coconut vanilla caramel maple cinnamon ginger nutty buttery cheesy
dainty delicate petite wee mini jumbo mighty giant gentle tender loving caring helpful cheery upbeat
gleeful joyful blissful content peaceful restful tranquil serene easy relaxed lazy dozy drowsy snoozy
napping cheeky nifty snappy zingy jazzy groovy funky quirky wacky goofy daffy dizzy whirly twisty
tumbling rolling rocking swinging sliding splashing paddling sailing drifting wandering roaming exploring
daring adventurous gallant plucky sturdy steady solid trusty true genuine golden early morning evening
dawn twilight midnight autumn spring summer winter tropical coastal woodland alpine meadow garden
`);

export const NOUNS = words(`
peach apple pear plum cherry berry grape melon mango lemon lime orange banana papaya apricot fig kiwi
coconut pineapple cookie cupcake muffin biscuit cracker pretzel waffle pancake donut brownie pudding
custard jelly noodle dumpling mochi onigiri sushi ramen udon tofu bean pea carrot corn potato pumpkin
radish turnip tomato cucumber lettuce olive almond walnut peanut cashew raisin honeycomb marshmallow
toffee fudge candy lollipop sundae sorbet smoothie lemonade cocoa porridge omelet bagel croissant
bunny kitten puppy panda koala otter duckling lamb pony fawn hedgehog squirrel chipmunk hamster penguin
owl robin sparrow finch bluebird dove swan goose chick turtle frog snail ladybug butterfly bee
dragonfly firefly cricket seal dolphin whale starfish seahorse crab clam octopus jellyfish goldfish
minnow trout salmon tadpole alpaca llama camel zebra giraffe elephant hippo monkey lemur sloth parrot
toucan flamingo pelican peacock rooster hen beaver badger raccoon fox bear moose deer rabbit mouse
cub foal calf piglet goat sheep donkey kangaroo wombat quokka lynx puffin pigeon canary budgie gecko
cloud rainbow sunbeam moonbeam star comet meadow valley brook creek pond lake river ocean beach shell
pebble stone hill mountain forest grove garden orchard blossom petal daisy tulip lily rose pansy
clover fern moss acorn pinecone maple willow cedar bamboo sakura breeze sunrise sunset sky island
lagoon harbor cove dune canyon trail path field pasture orchid poppy lotus jasmine lavender sunflower
dandelion bluebell buttercup marigold thistle ivy twig leaf feather snowflake icicle raindrop dewdrop
kite balloon lantern teapot teacup basket blanket pillow button ribbon mitten sock slipper boot
umbrella wagon bicycle sailboat rocket train bridge tower cabin cottage windmill lighthouse treehouse
puzzle marble puppet doll drum flute whistle bell chime music lullaby storybook crayon pencil paintbrush
lamp candle clock compass map kettle spoon bowl mug jar bottle bucket wheel sled scooter tricycle
carousel swing slide sandbox seesaw parade picnic festival pocket thimble needle quilt scarf hat bonnet
cape cloak crown pearl jewel gem crystal trophy medal tent campfire marshmallow raft canoe kayak
`);

const A = new Set(ADJECTIVES);
const N = new Set(NOUNS);
export const GAME_NAME = /^[a-z]{2,12}-[a-z]{2,12}$/;

const pickOf = (list, rand) => list[Math.floor(rand() * list.length)];
export const newGameName = (rand = Math.random) => `${pickOf(ADJECTIVES, rand)}-${pickOf(NOUNS, rand)}`;

// How a name is shown and said: HAPPY PEACH.
export const displayName = (name) => String(name).replace(/-/g, " ").toUpperCase();

// What a player types (any case, spaces, hyphens, or a pasted link) to the stored name,
// or null when it isn't two known words in adjective-noun order.
export function parseGameName(text) {
  const t = String(text ?? "").replace(/^.*#(?:g|room)\//i, "");
  const w = t.toLowerCase().split(/[\s\-_]+/).filter(Boolean);
  return w.length === 2 && A.has(w[0]) && N.has(w[1]) ? w.join("-") : null;
}
