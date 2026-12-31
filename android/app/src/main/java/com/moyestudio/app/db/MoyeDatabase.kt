package com.moyestudio.app.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase

@Database(
    entities = [
        DraftProjectEntity::class,
        DraftChapterEntity::class,
        BackupSnapshotEntity::class,
        GlobalInsertedPictureEntity::class,
    ],
    version = 2,
    exportSchema = false,
)
abstract class MoyeDatabase : RoomDatabase() {
    abstract fun draftDao(): DraftDao

    companion object {
        @Volatile
        private var instance: MoyeDatabase? = null

        val MIGRATION_1_2 = object : Migration(1, 2) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS `global_inserted_pictures` (
                        `bookId` TEXT NOT NULL,
                        `path` TEXT NOT NULL,
                        `hash` TEXT NOT NULL,
                        `bookTitle` TEXT NOT NULL,
                        `chapterId` TEXT NOT NULL,
                        `chapterTitle` TEXT NOT NULL,
                        `line` INTEGER NOT NULL,
                        `width` INTEGER NOT NULL,
                        `height` INTEGER NOT NULL,
                        `updatedAt` INTEGER NOT NULL,
                        PRIMARY KEY(`bookId`, `path`)
                    )
                    """.trimIndent(),
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS `index_global_inserted_pictures_hash` ON `global_inserted_pictures` (`hash`)",
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS `index_global_inserted_pictures_bookId` ON `global_inserted_pictures` (`bookId`)",
                )
            }
        }

        fun getInstance(context: Context): MoyeDatabase {
            return instance ?: synchronized(this) {
                instance ?: Room.databaseBuilder(
                    context.applicationContext,
                    MoyeDatabase::class.java,
                    "moye_studio.db",
                )
                    .addMigrations(MIGRATION_1_2)
                    .setJournalMode(JournalMode.WRITE_AHEAD_LOGGING)
                    .build()
                    .also { instance = it }
            }
        }
    }
}
