/**
 * Attributes of the elements behind the components that an editor leaves alone
 * on purpose. They work in code. The drift test fails for a prop that is
 * neither described, nor in a component's `omitted`, nor here.
 */
const names = (list: string) => list.trim().split(/\s+/);

/** Every HTML element takes these. `aria-*` other than the label is not listed. */
export const globalAttributes: readonly string[] = names(`
about accessKey autoCapitalize autoCorrect autoFocus autoSave className
content contentEditable contextMenu datatype defaultChecked defaultValue
dir draggable enterKeyHint exportparts hidden id inert inputMode is
itemID itemProp itemRef itemScope itemType key lang nonce part popover
popoverTarget popoverTargetAction prefix property radioGroup rel
resource results rev role security slot spellCheck
suppressContentEditableWarning suppressHydrationWarning tabIndex title
translate typeof unselectable vocab aria-label color
`);

/** Attributes of forms, inputs, links and tables that need code or have no effect here. */
export const elementAttributes: readonly string[] = names(`
form formAction formEncType formMethod formNoValidate formTarget
acceptCharset encType noValidate autoComplete target closedby hrefLang
media ping type referrerPolicy pattern width height alt src size
multiple list step max min accept capture maxLength minLength readOnly
placeholder checked align valign bgcolor border cellPadding cellSpacing
frame rules summary headers abbr scope crossOrigin decoding
fetchPriority sizes srcSet useMap children
`);

/** What every element of the DOM tells about. Each has a variant with `Capture` at its end. */
export const domEvents: readonly string[] = names(`
onCopy onCut onPaste onCompositionEnd onCompositionStart onCompositionUpdate
onFocus onBlur onChange onBeforeInput onInput onReset onSubmit onInvalid
onLoad onError onKeyDown onKeyPress onKeyUp onAbort onCanPlay
onCanPlayThrough onDurationChange onEmptied onEncrypted onEnded onLoadedData
onLoadedMetadata onLoadStart onPause onPlay onPlaying onProgress
onRateChange onSeeked onSeeking onStalled onSuspend onTimeUpdate
onVolumeChange onWaiting onAuxClick onClick onContextMenu onDoubleClick
onDrag onDragEnd onDragEnter onDragExit onDragLeave onDragOver onDragStart
onDrop onMouseDown onMouseEnter onMouseLeave onMouseMove onMouseOut
onMouseOver onMouseUp onSelect onTouchCancel onTouchEnd onTouchMove
onTouchStart onPointerDown onPointerMove onPointerUp onPointerCancel
onPointerEnter onPointerLeave onPointerOver onPointerOut onScroll
onScrollEnd onWheel onAnimationStart onAnimationEnd onAnimationIteration
onToggle onBeforeToggle onTransitionCancel onTransitionEnd onTransitionRun
onTransitionStart
onGotPointerCapture onLostPointerCapture onCancel
`);

/** Presentation attributes of the svg behind an Icon. */
export const svgAttributes: readonly string[] = names(`
accentHeight accumulate additive alignmentBaseline allowReorder
alphabetic amplitude arabicForm ascent attributeName attributeType
autoReverse azimuth baseFrequency baseProfile baselineShift bbox begin
bias by calcMode capHeight clip clipPath clipPathUnits clipRule
colorInterpolation colorInterpolationFilters colorProfile colorRendering
contentScriptType contentStyleType crossOrigin cursor cx cy d decelerate
descent diffuseConstant direction display divisor dominantBaseline dur
dx dy edgeMode elevation enableBackground end exponent
externalResourcesRequired fill fillOpacity fillRule filter filterRes
filterUnits floodColor floodOpacity focusable fontFamily fontSize
fontSizeAdjust fontStretch fontStyle fontVariant fontWeight format fr
from fx fy g1 g2 glyphName glyphOrientationHorizontal
glyphOrientationVertical glyphRef gradientTransform gradientUnits
hanging height horizAdvX horizOriginX href ideographic imageRendering in
in2 intercept k k1 k2 k3 k4 kernelMatrix kernelUnitLength kerning
keyPoints keySplines keyTimes lengthAdjust letterSpacing lightingColor
limitingConeAngle local markerEnd markerHeight markerMid markerStart
markerUnits markerWidth mask maskContentUnits maskUnits mathematical max
media method min mode numOctaves offset opacity operator order orient
orientation origin overflow overlinePosition overlineThickness
paintOrder panose1 path pathLength patternContentUnits patternTransform
patternUnits pointerEvents points pointsAtX pointsAtY pointsAtZ
preserveAlpha preserveAspectRatio primitiveUnits r radius refX refY
renderingIntent repeatCount repeatDur requiredExtensions
requiredFeatures restart result rotate rx ry scale seed shapeRendering
slope spacing specularConstant specularExponent speed spreadMethod
startOffset stdDeviation stemh stemv stitchTiles stopColor stopOpacity
strikethroughPosition strikethroughThickness string stroke
strokeDasharray strokeDashoffset strokeLinecap strokeLinejoin
strokeMiterlimit strokeOpacity strokeWidth surfaceScale systemLanguage
tableValues target targetX targetY textAnchor textDecoration textLength
textRendering to transform type u1 u2 underlinePosition
underlineThickness unicode unicodeBidi unicodeRange unitsPerEm
vAlphabetic vHanging vIdeographic vMathematical values vectorEffect
version vertAdvY vertOriginX vertOriginY viewBox viewTarget visibility
width widths wordSpacing writingMode x x1 x2 xChannelSelector xHeight
xlinkActuate xlinkArcrole xlinkHref xlinkRole xlinkShow xlinkTitle
xlinkType xmlBase xmlLang xmlSpace xmlns xmlnsXlink y y1 y2
yChannelSelector z zoomAndPan
`);
