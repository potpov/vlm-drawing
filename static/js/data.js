// Page metadata. Drawings live in samples.js (server predictions); TRAIN.ex lists extra static examples cropped from the paper figures.

const LINKS = {
  arxiv: 'https://arxiv.org/abs/2612.37223',
  code: 'https://github.com/potpov/vlm-drawing-code',
  dataset: 'https://huggingface.co/datasets/sketchingsquad/vlm-drawing-data',
};

const MODELS = {
  'gemma3-27b': { name: 'Gemma-3 27B', open: true },
  'qwen3-32b': { name: 'Qwen-VL-3 32B', open: true },
  'qwen35-27b': { name: 'Qwen-VL-3.5 27B', open: true },
  'qwen38-27b': { name: 'Qwen3.8 27B', open: true },
  'claude-haiku-45': { name: 'Claude Haiku 4.5' },
  'gpt-54': { name: 'GPT-5.4' },
  'claude-opus-5': { name: 'Claude Opus 5' },
  'gpt-56-sol': { name: 'GPT-5.6-sol' },
  'gemini-35-flash-lite': { name: 'Gemini 3.5 Flash-Lite' },
  'gemini-38-flash': { name: 'Gemini 3.8 Flash' },
};

// pos: where the task sits in the task space (source of content, transformation), as in the viewer
const BENCH = [
 {
  "id": "complex-figure",
  "pos": [5, 1],
  "name": "Complex-figure Copying",
  "group": "Perception-based",
  "metric": "Chamfer",
  "desc": "Reproduce a given geometric figure as accurately as possible, inspired by the Bender-Gestalt and Rey–Osterrieth tests."
 },
 {
  "id": "shape-completion",
  "pos": [3, 1],
  "name": "Shape Completion",
  "group": "Perceptually-guided",
  "metric": "Acc",
  "desc": "Add the single missing edge that closes a polygon."
 },
 {
  "id": "shape-arrangement",
  "pos": [3, 1.5],
  "name": "Shape Arrangement",
  "group": "Perceptually-guided",
  "metric": "Acc",
  "desc": "Place a polygon at a specified position relative to a given shape."
 },
 {
  "id": "sketch-completion",
  "pos": [3, 2],
  "name": "Sketch Completion",
  "group": "Perceptually-guided",
  "metric": "Acc",
  "desc": "Extend a partial TU-Berlin sketch into a recognizable object of the named category."
 },
 {
  "id": "sketch-completion-points",
  "pos": [3, 2],
  "name": "Sketch Completion w/ Points",
  "group": "Perceptually-guided",
  "metric": "Acc",
  "desc": "Same as Sketch Completion, with the existing strokes also given as drawing commands."
 },
 {
  "id": "draw-objects",
  "pos": [1, 1],
  "name": "Draw Objects",
  "group": "Memory-based",
  "metric": "Acc",
  "desc": "Sketch a familiar QuickDraw object category from its name alone."
 },
 {
  "id": "text-shapes",
  "pos": [1, 1.5],
  "name": "Text-Instructed Shapes",
  "group": "Memory-based",
  "metric": "Acc",
  "desc": "Arrange, inscribe or nest geometric shapes following a text instruction."
 },
 {
  "id": "functions",
  "pos": [1, 1],
  "name": "Functions",
  "group": "Memory-based",
  "metric": "Acc",
  "desc": "Plot a linear, polynomial, trigonometric, exponential, logarithmic, reciprocal or square-root function."
 }
];

// pos: where the task sits in the task space, as for BENCH
const TRAIN = [
 {
  "family": "Visual Reproduction",
  "color": "vr",
  "tasks": [
   {
    "id": "copy",
    "pos": [5, 1],
    "name": "Copy",
    "long": false,
    "desc": "Reproduce a geometric figure built from parametric primitives such as polygons and closed curves.",
    "ex": [
     {
      "img": "copy",
      "instr": "Copy the image"
     },
     {
      "img": "copy/t1",
      "instr": "Copy the provided image"
     },
     {
      "img": "copy/t2",
      "instr": "Copy the provided image"
     },
     {
      "img": "copy/t3",
      "instr": "Copy the provided image"
     },
     {
      "img": "copy/t4",
      "instr": null
     },
     {
      "img": "copy/t5",
      "instr": null
     },
     {
      "img": "copy/t6",
      "instr": null
     },
     {
      "img": "copy/t7",
      "instr": null
     }
    ]
   },
   {
    "id": "colorcopy",
    "pos": [5, 1],
    "name": "Color-conditioned copy",
    "long": false,
    "desc": "Reproduce only the strokes of a specified color, or all strokes except them.",
    "ex": [
     {
      "img": "colorcopy-red",
      "instr": "Copy the red sides"
     },
     {
      "img": "colorcopy-blue",
      "instr": "Copy the blue curves"
     },
     {
      "img": "colorcopy/t1",
      "instr": "Copy all curves that are colored grey"
     },
     {
      "img": "colorcopy/t2",
      "instr": "Copy all curves that are not colored black"
     },
     {
      "img": "colorcopy/t3",
      "instr": "Copy all curves that are colored grey"
     },
     {
      "img": "colorcopy/t4",
      "instr": "Copy all sides of the shape that are not colored brown"
     },
     {
      "img": "colorcopy/t5",
      "instr": "Copy all sides of the shape that are not colored red"
     },
     {
      "img": "colorcopy/t6",
      "instr": "Copy all sides of the shape that are not colored red"
     }
    ]
   }
  ]
 },
 {
  "family": "Spatially Guided Drawing",
  "color": "sg",
  "tasks": [
   {
    "id": "trail",
    "pos": [3, 1],
    "name": "Trail making",
    "long": false,
    "desc": "Connect numbered points in the specified order with a continuous trajectory.",
    "ex": [
     {
      "img": "trail",
      "instr": "Connect the numbered points in order"
     },
     {
      "img": "trail/t1",
      "instr": "Connect the numbered squares in the following order: 1 → 6"
     },
     {
      "img": "trail/t2",
      "instr": "Connect the numbered squares in the following order: 1 → 9"
     },
     {
      "img": "trail/t3",
      "instr": "Connect the numbered circles in the following order: 1 → 9"
     },
     {
      "img": "trail/t4",
      "instr": null
     },
     {
      "img": "trail/t5",
      "instr": null
     },
     {
      "img": "trail/t6",
      "instr": null
     },
     {
      "img": "trail/t7",
      "instr": null
     }
    ]
   },
   {
    "id": "place",
    "pos": [3, 1.5],
    "name": "Place digits",
    "long": false,
    "desc": "Draw a digit at given coordinates or relative to existing strokes.",
    "ex": [
     {
      "img": "place-box",
      "instr": "Draw 2 inside box B"
     },
     {
      "img": "place-next",
      "instr": "Draw 7 next to 3"
     },
     {
      "img": "place/t1",
      "instr": "Draw the digit 8 inside a bounding box with top-left corner at (117, 87), width 126 and height 126"
     },
     {
      "img": "place/t2",
      "instr": "Draw the digit 1 in the top-right of the canvas"
     },
     {
      "img": "place/t3",
      "instr": "Draw the digit 5 centered at (89, 280), about 121 pixels tall"
     },
     {
      "img": "place/t4",
      "instr": null
     },
     {
      "img": "place/t5",
      "instr": null
     },
     {
      "img": "place/t6",
      "instr": null
     }
    ]
   }
  ]
 },
 {
  "family": "Symbolic-to-Visual Drawing",
  "color": "sv",
  "tasks": [
   {
    "id": "continue",
    "pos": [3, 1],
    "name": "Continue sequence",
    "long": true,
    "desc": "Infer the rule of a numerical sequence and draw the next element.",
    "ex": [
     {
      "img": "continue",
      "instr": "Continue the numerical sequence"
     },
     {
      "img": "continue/t1",
      "instr": null
     },
     {
      "img": "continue/t2",
      "instr": null
     },
     {
      "img": "continue/t3",
      "instr": null
     },
     {
      "img": "continue/t4",
      "instr": null
     }
    ]
   },
   {
    "id": "reverse",
    "pos": [3, 1],
    "name": "Reverse sequence",
    "long": true,
    "desc": "Append the given digits in reverse order.",
    "ex": [
     {
      "img": "reverse",
      "instr": "Append the digits in reverse order"
     },
     {
      "img": "reverse/t1",
      "instr": null
     },
     {
      "img": "reverse/t2",
      "instr": null
     },
     {
      "img": "reverse/t3",
      "instr": null
     }
    ]
   },
   {
    "id": "expression",
    "pos": [3, 1],
    "name": "Complete expression",
    "long": true,
    "desc": "Complete an arithmetic expression by drawing the missing digits.",
    "ex": [
     {
      "img": "expression",
      "instr": "Complete the arithmetic equation"
     },
     {
      "img": "expression/t1",
      "instr": "Complete the equation by drawing the result digit(s)"
     },
     {
      "img": "expression/t2",
      "instr": "Complete the equation by drawing the result digit(s)"
     },
     {
      "img": "expression/t3",
      "instr": "Complete the equation by drawing the result digit(s)"
     },
     {
      "img": "expression/t4",
      "instr": null
     },
     {
      "img": "expression/t5",
      "instr": null
     },
     {
      "img": "expression/t6",
      "instr": null
     }
    ]
   }
  ]
 }
];

const RESULTS = [
 {
  "id": "qwen35-27b",
  "name": "Qwen-VL-3.5 27B"
 },
 {
  "id": "qwen3-32b",
  "name": "Qwen-VL-3 32B"
 },
 {
  "id": "gemma4-e4b",
  "name": "Gemma-4-E4B"
 }
];

