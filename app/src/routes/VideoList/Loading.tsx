import { Skeleton } from "@/components/Skeleton";
import { View } from "react-native";

const SKELETON_WIDTHS = [85, 62, 92, 45, 76, 30, 55, 95, 70, 40, 88, 35, 66, 52, 78, 25];

function VideoLoading({ index, coverHeight }: { index: number; coverHeight: number }) {
  const width = SKELETON_WIDTHS[index % SKELETON_WIDTHS.length];
  return (
    <View className="flex-1 gap-3">
      <Skeleton animation="pulse" width="100%" height={coverHeight} />
      <View className="gap-2">
        <Skeleton animation="wave" width={`${width}%`} height={15} />
        {index % 2 === 0 ? (
          <Skeleton
            animation="wave"
            width={`${SKELETON_WIDTHS[(index + 7) % SKELETON_WIDTHS.length]}%`}
            height={15}
          />
        ) : (
          <View className="h-3" />
        )}
      </View>
      <View className="flex-row justify-between">
        <Skeleton animation="wave" width={60} height={12} />
        <Skeleton animation="wave" width={50} height={12} />
      </View>
    </View>
  );
}

export default VLoading;

function VLoading({ columns = 2, coverHeight = 110 }: { columns?: number; coverHeight?: number }) {
  return (
    <View>
      {Array(10)
        .fill(null)
        .map((_, rowIndex) => {
          return (
            <View className="mb-4 flex-row gap-3 px-2 pb-2" key={rowIndex}>
              {Array.from({ length: columns }, (__, colIndex) => (
                <VideoLoading
                  key={colIndex}
                  index={rowIndex * columns + colIndex}
                  coverHeight={coverHeight}
                />
              ))}
            </View>
          );
        })}
    </View>
  );
}
