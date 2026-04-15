import {
    Atlas,
    Canvas,
    ClipOp,
    Group,
    SkImage,
    SkRect,
    Skia,
    useImage,
} from "@shopify/react-native-skia";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Gesture,
    GestureDetector,
    GestureHandlerRootView,
} from "react-native-gesture-handler";
import Animated, {
    useDerivedValue,
    useSharedValue,
    withDecay,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { CanvasItem } from "./types";

const ATLAS_PADDING = 2;
const ATLAS_CORNER_RADIUS = 8;
const SPRITE_SCALE = 2.88;
const getRandomValueBetween = (min: number, max: number) =>
    Math.random() * (max - min) + min;

const items: CanvasItem[] = Array.from({ length: 500 }, (_, index) => ({
    id: index.toString(),
    x: getRandomValueBetween(-4000, 4000),
    y: getRandomValueBetween(-4000, 4000),
    radius: 42,
}));

const SOURCE_IMAGE_SIZE = 256;
const getItemUrl = (item: CanvasItem) =>
    item.iconUrl ??
    `https://picsum.photos/seed/${item.id}/${SOURCE_IMAGE_SIZE}/${SOURCE_IMAGE_SIZE}`;

const fitRect = (
    srcWidth: number,
    srcHeight: number,
    x: number,
    y: number,
    targetSize: number,
) => {
    const scale = Math.min(targetSize / srcWidth, targetSize / srcHeight);
    const width = srcWidth * scale;
    const height = srcHeight * scale;
    const offsetX = x + (targetSize - width) / 2;
    const offsetY = y + (targetSize - height) / 2;
    return Skia.XYWHRect(offsetX, offsetY, width, height);
};

type AtlasBundle = {
    image: SkImage;
    spriteByUrl: Record<string, SkRect>;
    spriteSize: number;
};

const buildRuntimeAtlas = (
    loadedByUrl: Record<string, SkImage>,
    spriteSize: number,
): AtlasBundle | null => {
    const urls = Object.keys(loadedByUrl);
    if (urls.length === 0) {
        return null;
    }

    const cellsPerRow = Math.ceil(Math.sqrt(urls.length));
    const cellSize = spriteSize + ATLAS_PADDING * 2;
    const rows = Math.ceil(urls.length / cellsPerRow);
    const atlasWidth = cellsPerRow * cellSize;
    const atlasHeight = rows * cellSize;
    console.log("[Atlas] building", {
        urls: urls.length,
        cellsPerRow,
        rows,
        atlasWidth,
        atlasHeight,
        spriteSize,
    });

    const surface = Skia.Surface.MakeOffscreen(atlasWidth, atlasHeight);
    if (!surface) {
        console.error("[Atlas] failed to create offscreen surface", {
            atlasWidth,
            atlasHeight,
        });
        return null;
    }

    const canvas = surface.getCanvas();
    canvas.clear(Skia.Color("transparent"));
    const paint = Skia.Paint();
    const spriteByUrl: Record<string, SkRect> = {};

    urls.forEach((url, index) => {
        const image = loadedByUrl[url];
        const col = index % cellsPerRow;
        const row = Math.floor(index / cellsPerRow);
        const left = col * cellSize + ATLAS_PADDING;
        const top = row * cellSize + ATLAS_PADDING;
        const spriteRect = Skia.XYWHRect(left, top, spriteSize, spriteSize);

        spriteByUrl[url] = spriteRect;

        const imageSrcRect = Skia.XYWHRect(0, 0, image.width(), image.height());
        const imageDstRect = fitRect(
            image.width(),
            image.height(),
            left,
            top,
            spriteSize,
        );

        canvas.save();
        canvas.clipRRect(
            Skia.RRectXY(spriteRect, ATLAS_CORNER_RADIUS, ATLAS_CORNER_RADIUS),
            ClipOp.Intersect,
            true,
        );
        canvas.drawImageRect(image, imageSrcRect, imageDstRect, paint, false);
        canvas.restore();
    });

    surface.flush();
    const snapshot = surface.makeImageSnapshot();
    const atlasImage = snapshot.makeNonTextureImage();
    console.log("[Atlas] snapshot ready", {
        snapshotWidth: snapshot.width(),
        snapshotHeight: snapshot.height(),
        atlasWidth: atlasImage.width(),
        atlasHeight: atlasImage.height(),
    });

    return {
        image: atlasImage,
        spriteByUrl,
        spriteSize,
    };
};

type ImageLoaderProps = {
    url: string;
    onLoad: (url: string, image: SkImage) => void;
};

const ImageLoader = ({ url, onLoad }: ImageLoaderProps) => {
    const image = useImage(url, (error) => {
        console.error("[Atlas][ImageLoader] failed to load", {
            url,
            error: error.message,
        });
    });

    useEffect(() => {
        console.log("[Atlas][ImageLoader] requesting", { url });
    }, [url]);

    useEffect(() => {
        if (!image) {
            return;
        }
        console.log("[Atlas][ImageLoader] loaded", {
            url,
            width: image.width(),
            height: image.height(),
        });
        onLoad(url, image);
    }, [image, onLoad, url]);

    return null;
};

export default function InfiniteCanvas() {
    const panX = useSharedValue(0);
    const panY = useSharedValue(0);
    const prevPanX = useSharedValue(0);
    const prevPanY = useSharedValue(0);
    const scalePrevious = useSharedValue(1);
    const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
    const loadedByUrlRef = useRef<Record<string, SkImage>>({});
    const [loadedCount, setLoadedCount] = useState(0);

    const transform = useDerivedValue(() => {
        return [
            { translateX: panX.value },
            { translateY: panY.value },
            { scale: scalePrevious.value },
        ];
    });

    const uniqueUrls = useMemo(() => {
        const urls = new Set<string>();
        items.forEach((item) => urls.add(getItemUrl(item)));
        return Array.from(urls);
    }, []);

    const maxRadius = useMemo(
        () => items.reduce((acc, item) => Math.max(acc, item.radius), 0),
        [],
    );
    const spriteSize = useMemo(() => maxRadius * SPRITE_SCALE, [maxRadius]);

    const onImageLoaded = useCallback((url: string, image: SkImage) => {
        if (loadedByUrlRef.current[url] === image) {
            return;
        }
        if (loadedByUrlRef.current[url]) {
            loadedByUrlRef.current[url] = image;
            return;
        }

        loadedByUrlRef.current[url] = image;
        setLoadedCount((count) => count + 1);
    }, []);

    const atlas = useMemo(() => {
        if (loadedCount < uniqueUrls.length) {
            return null;
        }
        return buildRuntimeAtlas(loadedByUrlRef.current, spriteSize);
    }, [loadedCount, spriteSize, uniqueUrls.length]);

    const atlasSprites = useMemo(() => {
        if (!atlas) {
            return [];
        }
        return items
            .map((item) => atlas.spriteByUrl[getItemUrl(item)])
            .filter((sprite): sprite is SkRect => sprite !== undefined);
    }, [atlas]);

    const atlasTransforms = useMemo(() => {
        if (!atlas) {
            return [];
        }
        return items
            .map((item) => {
                const sprite = atlas.spriteByUrl[getItemUrl(item)];
                if (!sprite) {
                    return null;
                }
                const itemScale = selectedItemId === item.id ? 0.95 : 1;
                const tx = item.x - (atlas.spriteSize * itemScale) / 2;
                const ty = item.y - (atlas.spriteSize * itemScale) / 2;
                return Skia.RSXform(itemScale, 0, tx, ty);
            })
            .filter((transform) => transform !== null);
    }, [atlas, selectedItemId]);

    useEffect(() => {
        console.log("[Atlas] load progress", {
            loadedCount,
            totalUrls: uniqueUrls.length,
            spriteSize,
        });
    }, [loadedCount, uniqueUrls.length, spriteSize]);

    useEffect(() => {
        if (!atlas) {
            console.log("[Atlas] atlas not ready yet");
            return;
        }
        console.log("[Atlas] atlas built", {
            atlasWidth: atlas.image.width(),
            atlasHeight: atlas.image.height(),
            spriteEntries: Object.keys(atlas.spriteByUrl).length,
            spritesForItems: atlasSprites.length,
            transformsForItems: atlasTransforms.length,
        });
    }, [atlas, atlasSprites.length, atlasTransforms.length]);

    useEffect(() => {
        if (atlasSprites.length !== atlasTransforms.length) {
            console.warn("[Atlas] sprites/transforms mismatch", {
                sprites: atlasSprites.length,
                transforms: atlasTransforms.length,
            });
        }
    }, [atlasSprites.length, atlasTransforms.length]);

    const handleTap = useCallback(
        (
            screenX: number,
            screenY: number,
            currentZoom: number,
            currentPanX: number,
            currentPanY: number,
        ) => {
            const worldX = (screenX - currentPanX) / currentZoom;
            const worldY = (screenY - currentPanY) / currentZoom;

            const tappedItem = items.find((item: CanvasItem) => {
                return (
                    worldX >= item.x - item.radius &&
                    worldX <= item.x + item.radius &&
                    worldY >= item.y - item.radius &&
                    worldY <= item.y + item.radius
                );
            });

            setSelectedItemId(tappedItem ? tappedItem.id : null);
            if (tappedItem) {
                console.log("tapped item:", tappedItem.id);
            }
        },
        //eslint-disable-next-line
        [],
    );

    const tapGesture = Gesture.Tap().onStart((event) => {
        scheduleOnRN(
            handleTap,
            event.x,
            event.y,
            scalePrevious.value,
            panX.value,
            panY.value,
        );
    });

    const panGesture = Gesture.Pan()
        .onStart((event) => {
            prevPanX.value = event.translationX;
            prevPanY.value = event.translationY;
        })
        .onUpdate((event) => {
            const deltaX = event.translationX - prevPanX.value;
            const deltaY = event.translationY - prevPanY.value;

            panX.value += deltaX;
            panY.value += deltaY;

            prevPanX.value = event.translationX;
            prevPanY.value = event.translationY;
        })
        .onEnd((event) => {
            panX.value = withDecay({
                velocity: event.velocityX,
                deceleration: 0.998,
                clamp: [-5000, 5000],
            });

            panY.value = withDecay({
                velocity: event.velocityY,
                deceleration: 0.998,
                clamp: [-5000, 5000],
            });
        });

    const pinchGesture = Gesture.Pinch().onUpdate((event) => {
        const zoomSensitivity = 0.05;
        const rawScale = 1 + (event.scale - 1) * zoomSensitivity;
        const newZoom = Math.max(
            0.1,
            Math.min(2.0, scalePrevious.value * rawScale),
        );

        const currentFocalX = event.focalX;
        const currentFocalY = event.focalY;

        const worldX = (currentFocalX - panX.value) / scalePrevious.value;
        const worldY = (currentFocalY - panY.value) / scalePrevious.value;

        scalePrevious.value = newZoom;
        panX.value = currentFocalX - worldX * newZoom;
        panY.value = currentFocalY - worldY * newZoom;
    });

    const composedGesture = Gesture.Simultaneous(
        panGesture,
        pinchGesture,
        tapGesture,
    );

    return (
        <GestureHandlerRootView>
            {uniqueUrls.map((url) => (
                <ImageLoader key={url} url={url} onLoad={onImageLoaded} />
            ))}
            <GestureDetector gesture={composedGesture}>
                <Animated.View style={{ flex: 1, backgroundColor: "darkgray" }}>
                    <Canvas style={{ flex: 1 }}>
                        <Group transform={transform}>
                            {atlas && (
                                <Atlas
                                    image={atlas.image}
                                    sprites={atlasSprites}
                                    transforms={atlasTransforms}
                                />
                            )}
                        </Group>
                    </Canvas>
                </Animated.View>
            </GestureDetector>
        </GestureHandlerRootView>
    );
}
