import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { c } from "../theme";

export function MediaLoadingOverlay() {
  const opacity = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 0.8, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.35, duration: 700, easing: Easing.inOut(Easing.ease), useNativeDriver: true }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [opacity]);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.loading, { opacity }]}>
      <ActivityIndicator color={c.orange} />
    </Animated.View>
  );
}

export function MediaImage({
  uri,
  style,
  resizeMode = "cover",
}: {
  uri: string;
  style: StyleProp<ViewStyle>;
  resizeMode?: "cover" | "contain";
}) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  return (
    <View style={[styles.container, style]}>
      {!failed && (
        <Image
          source={{ uri }}
          resizeMode={resizeMode}
          style={[StyleSheet.absoluteFill, loading && styles.hidden]}
          onLoadStart={() => { setLoading(true); setFailed(false); }}
          onLoadEnd={() => setLoading(false)}
          onError={() => { setLoading(false); setFailed(true); }}
        />
      )}
      {loading && !failed && <MediaLoadingOverlay />}
      {failed && (
        <View style={styles.failed}>
          <Ionicons name="image-outline" color={c.muted} size={22} />
          <Text style={styles.failedText}>Media couldn’t load</Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { overflow: "hidden", backgroundColor: c.surface2 },
  hidden: { opacity: 0 },
  loading: { alignItems: "center", justifyContent: "center", backgroundColor: "#14151e" },
  failed: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", gap: 7, backgroundColor: "#14151e" },
  failedText: { color: c.muted, fontSize: 10 },
});
