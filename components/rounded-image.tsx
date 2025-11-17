import {
    Group,
    Image,
    point,
    rect,
    rrect,
    useImage,
} from "@shopify/react-native-skia";

interface RoundedImageProps {
    cx: number;
    cy: number;
    r: number;
    iconUrl: string;
}

export const RoundedImage: React.FC<RoundedImageProps> = ({
    cx,
    cy,
    r,
    iconUrl,
}) => {
    const image = useImage(iconUrl);
    const roundedRect = rrect(
        rect(cx - r * 0.6, cy - r * 0.6, r * 1.2, r * 1.2),
        8,
        8
    );

    if (!image) {
        return null;
    }

    return (
        <Group
            origin={point(cx, cy)}
            clip={roundedRect}
            transform={[{ scale: 1.2 }]}
        >
            <Image
                image={image}
                fit="contain"
                x={cx - r * 0.6}
                y={cy - r * 0.6}
                width={r * 1.2}
                height={r * 1.2}
            />
        </Group>
    );
};
