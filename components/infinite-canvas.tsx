import { Canvas, Group } from "@shopify/react-native-skia";
import { useCallback, useState } from "react";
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
import { items } from "./data";
import { RoundedImage } from "./rounded-image";
import { CanvasItem } from "./types";

export default function InfiniteCanvas() {
    const panX = useSharedValue(0);
    const panY = useSharedValue(0);
    const prevPanX = useSharedValue(0);
    const prevPanY = useSharedValue(0);
    const scalePrevious = useSharedValue(1);
    const [selectedItemId, setSelectedItemId] = useState<string | null>(null);

    const transform = useDerivedValue(() => {
        return [
            { translateX: panX.value },
            { translateY: panY.value },
            { scale: scalePrevious.value },
        ];
    });

    const handleTap = useCallback(
        (
            screenX: number,
            screenY: number,
            currentZoom: number,
            currentPanX: number,
            currentPanY: number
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
        []
    );

    const tapGesture = Gesture.Tap().onStart((event) => {
        scheduleOnRN(
            handleTap,
            event.x,
            event.y,
            scalePrevious.value,
            panX.value,
            panY.value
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
            Math.min(2.0, scalePrevious.value * rawScale)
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
        tapGesture
    );

    return (
        <GestureHandlerRootView>
            <GestureDetector gesture={composedGesture}>
                <Animated.View style={{ flex: 1, backgroundColor: "darkgray" }}>
                    <Canvas style={{ flex: 1 }}>
                        <Group transform={transform}>
                            {items?.map((item) => {
                                const isSelected = selectedItemId === item.id;
                                return (
                                    <Group
                                        key={item.id}
                                        transform={[
                                            { scale: isSelected ? 0.95 : 1 },
                                        ]}
                                        origin={{ x: item.x, y: item.y }}
                                    >
                                        <RoundedImage
                                            cx={item.x}
                                            cy={item.y}
                                            r={item.radius * 2}
                                            iconUrl="https://picsum.photos/1024/1024.jpg"
                                        />
                                    </Group>
                                );
                            })}
                        </Group>
                    </Canvas>
                </Animated.View>
            </GestureDetector>
        </GestureHandlerRootView>
    );
}
