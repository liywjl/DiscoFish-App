import { Redirect, useLocalSearchParams } from "expo-router";

// Forward discofish://pair links to the connection flow on the index route.
export default function Pair() {
	const { code } = useLocalSearchParams<{ code?: string }>();
	return <Redirect href={code ? { pathname: "/", params: { code } } : "/"} />;
}
