package com.moyestudio.app.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase

@Database(
    entities = [
        DraftProjectEntity::class,
        DraftChapterEntity::class,
        BackupSnapshotEntity::class,
    ],
    version = 1,
    exportSchema = false,
)
abstract class MoyeDatabase : RoomDatabase() {
    abstract fun draftDao(): DraftDao

    companion object {
        @Volatile
        private var instance: MoyeDatabase? = null

        fun getInstance(context: Context): MoyeDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    MoyeDatabase::class.java,
                    "moye_studio.db",
                )
                    .setJournalMode(JournalMode.WRITE_AHEAD_LOGGING)
                    .build()
                    .also { instance = it }
            }
        }
    }
}
