import React from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { AsyncSkia } from "../components/async-skia";
import InfiniteCanvas from "../components/infinite-canvas";

export default function Page() {
    return (
        <React.Suspense fallback={<ActivityIndicator />}>
            <AsyncSkia />
            <InfiniteCanvas />
        </React.Suspense>
    );
}
