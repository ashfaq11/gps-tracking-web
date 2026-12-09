package com.gpstracking.nativeapp.data

import android.content.Context
import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.Upsert
import com.gpstracking.core.Fix
import com.gpstracking.core.todayIst
import kotlinx.serialization.builtins.ListSerializer
import kotlinx.serialization.json.Json
import java.time.LocalDate

/** Days of history kept on the phone; older ones are deleted when the app starts. */
const val OFFLINE_DAYS = 7

/**
 * One opened history day of one vehicle, as JSON. Saved after every successful load,
 * so History opens at once (and with no signal at all) on a day seen before.
 */
@Entity(tableName = "day_trail")
class DayTrailRow(
    /** "userId|deviceId|yyyy-mm-dd". */
    @PrimaryKey val rowKey: String,
    val userId: Long,
    val deviceId: String,
    /** ISO date, so "older than" is a plain string comparison. */
    val day: String,
    val savedAtMillis: Long,
    val fixesJson: String,
)

@Dao
interface DayTrailDao {
    @Query("SELECT * FROM day_trail WHERE rowKey = :key")
    suspend fun get(key: String): DayTrailRow?

    @Upsert
    suspend fun put(row: DayTrailRow)

    @Query("DELETE FROM day_trail WHERE day < :oldestDay")
    suspend fun deleteBefore(oldestDay: String)

    @Query("DELETE FROM day_trail")
    suspend fun deleteAll()
}

@Database(entities = [DayTrailRow::class], version = 1, exportSchema = false)
abstract class OfflineDb : RoomDatabase() {
    abstract fun dayTrails(): DayTrailDao

    companion object {
        fun open(context: Context): OfflineDb =
            Room.databaseBuilder(context.applicationContext, OfflineDb::class.java, "offline.db")
                // A cache: a future schema change simply starts it empty.
                .fallbackToDestructiveMigration()
                .build()
    }
}

/** What [FleetRepository] needs from the offline store; a fake in tests. */
interface DayStore {
    suspend fun load(userId: Long, deviceId: String, day: LocalDate): Pair<Long, List<Fix>>?
    suspend fun save(userId: Long, deviceId: String, day: LocalDate, fixes: List<Fix>)
    suspend fun prune()
    suspend fun clear()
}

class RoomDayStore(private val dao: DayTrailDao) : DayStore {
    private val json = Json { ignoreUnknownKeys = true; explicitNulls = false }
    private val serializer = ListSerializer(Fix.serializer())

    private fun key(userId: Long, deviceId: String, day: LocalDate) = "$userId|$deviceId|$day"

    /** The saved fixes and when they were saved, or null. */
    override suspend fun load(userId: Long, deviceId: String, day: LocalDate): Pair<Long, List<Fix>>? =
        runCatching {
            dao.get(key(userId, deviceId, day))?.let { it.savedAtMillis to json.decodeFromString(serializer, it.fixesJson) }
        }.getOrNull()

    override suspend fun save(userId: Long, deviceId: String, day: LocalDate, fixes: List<Fix>) {
        if (day.isBefore(todayIst().minusDays(OFFLINE_DAYS - 1L))) return
        runCatching {
            dao.put(
                DayTrailRow(
                    key(userId, deviceId, day), userId, deviceId, day.toString(),
                    System.currentTimeMillis(), json.encodeToString(serializer, fixes),
                ),
            )
        }
    }

    override suspend fun prune() {
        runCatching { dao.deleteBefore(todayIst().minusDays(OFFLINE_DAYS - 1L).toString()) }
    }

    override suspend fun clear() {
        runCatching { dao.deleteAll() }
    }
}
