package expo.modules.workoutworker.utils

import com.ajfg297.forza.workoutworker.AbsoluteWarmupLoad
import com.ajfg297.forza.workoutworker.AllSetsScope
import com.ajfg297.forza.workoutworker.CardioExerciseBlueprint
import com.ajfg297.forza.workoutworker.CardioTarget
import com.ajfg297.forza.workoutworker.DistanceCardioTarget
import com.ajfg297.forza.workoutworker.FinishWorkoutCommand
import com.ajfg297.forza.workoutworker.LowestSetsScope
import com.ajfg297.forza.workoutworker.PercentWarmupLoad
import com.ajfg297.forza.workoutworker.SetScope
import com.ajfg297.forza.workoutworker.RecordedCardioExercise
import com.ajfg297.forza.workoutworker.RecordedExercise
import com.ajfg297.forza.workoutworker.RecordedWeightedExercise
import com.ajfg297.forza.workoutworker.TimeCardioTarget
import com.ajfg297.forza.workoutworker.WarmupLoad
import com.ajfg297.forza.workoutworker.WeightedExerciseBlueprint
import com.ajfg297.forza.workoutworker.WorkoutEndedEvent
import com.ajfg297.forza.workoutworker.WorkoutMessagePayload
import com.ajfg297.forza.workoutworker.WorkoutStartedEvent
import com.ajfg297.forza.workoutworker.WorkoutUpdatedEvent
import com.squareup.moshi.JsonAdapter
import com.squareup.moshi.JsonReader
import com.squareup.moshi.JsonWriter
import com.squareup.moshi.Moshi
import com.squareup.moshi.adapter
import com.squareup.moshi.adapters.PolymorphicJsonAdapterFactory
import com.squareup.moshi.kotlin.reflect.KotlinJsonAdapterFactory
import java.math.BigDecimal
import kotlin.time.Instant

class InstantAdapter : JsonAdapter<Instant>() {
    override fun fromJson(reader: JsonReader): Instant =
        Instant.parse(reader.nextString())

    override fun toJson(writer: JsonWriter, value: Instant?) {
        writer.value(value?.toString())
    }
}

class BigDecimalAdapter : JsonAdapter<BigDecimal>() {
    override fun fromJson(reader: JsonReader): BigDecimal =
        BigDecimal(reader.nextString())

    override fun toJson(writer: JsonWriter, value: BigDecimal?) {
        writer.value(value?.toString())
    }
}

object Json {
    val moshi: Moshi = Moshi.Builder()
        .add(
            PolymorphicJsonAdapterFactory.of(WorkoutMessagePayload::class.java, "type")
                .withSubtype(WorkoutStartedEvent::class.java, "WorkoutStartedEvent")
                .withSubtype(WorkoutUpdatedEvent::class.java, "WorkoutUpdatedEvent")
                .withSubtype(WorkoutEndedEvent::class.java, "WorkoutEndedEvent")
                .withSubtype(FinishWorkoutCommand::class.java, "FinishWorkoutCommand")
        )
        .add(
            PolymorphicJsonAdapterFactory.of(RecordedExercise::class.java, "type")
                .withSubtype(RecordedCardioExercise::class.java, "RecordedCardioExercise")
                .withSubtype(RecordedWeightedExercise::class.java, "RecordedWeightedExercise")
        )
        .add(
            PolymorphicJsonAdapterFactory.of(CardioTarget::class.java, "type")
                .withSubtype(DistanceCardioTarget::class.java, "distance")
                .withSubtype(TimeCardioTarget::class.java, "time")
        )
        .add(
            PolymorphicJsonAdapterFactory.of(SetScope::class.java, "type")
                .withSubtype(AllSetsScope::class.java, "allSets")
                .withSubtype(LowestSetsScope::class.java, "lowestSets")
        )
        .add(
            PolymorphicJsonAdapterFactory.of(WarmupLoad::class.java, "type")
                .withSubtype(PercentWarmupLoad::class.java, "percent")
                .withSubtype(AbsoluteWarmupLoad::class.java, "absolute")
        )
        .add(Instant::class.java, InstantAdapter())
        .add(BigDecimal::class.java, BigDecimalAdapter())
        .addLast(KotlinJsonAdapterFactory())
        .build()

    @OptIn(ExperimentalStdlibApi::class)
    inline fun <reified T> decodeFromString(json: String): T {


        val jsonAdapter: JsonAdapter<T> = moshi.adapter<T>()

        return jsonAdapter.fromJson(json) as T
    }

    @OptIn(ExperimentalStdlibApi::class)
    inline fun <reified T> encodeToString(value: T): String {


        val jsonAdapter: JsonAdapter<T> = moshi.adapter<T>()

        return jsonAdapter.toJson(value)
    }
}
