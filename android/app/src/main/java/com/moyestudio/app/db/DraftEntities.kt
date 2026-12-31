package com.moyestudio.app.db

import androidx.room.Entity
import androidx.room.ForeignKey
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "draft_projects")
data class DraftProjectEntity(
    @PrimaryKey
    val bookId: String,
    val title: String,
    val author: String,
    val lang: String,
    val cover: String,
    val css: String,
    val rule: String,
    val split: Boolean,
    val dirsJson: String,
    val pictureHistoryJson: String,
    val textProtectionJson: String,
    val editorStateJson: String,
    val chapterOrderJson: String,
    val extraMetaJson: String,
    val targetUri: String,
    val targetName: String,
    val chapterCount: Int,
    val totalChars: Int,
    val dirty: Boolean,
    val updatedAt: Long,
)

@Entity(
    tableName = "draft_chapters",
    primaryKeys = ["bookId", "chapterId"],
    foreignKeys = [
        ForeignKey(
            entity = DraftProjectEntity::class,
            parentColumns = ["bookId"],
            childColumns = ["bookId"],
            onDelete = ForeignKey.CASCADE,
        ),
    ],
    indices = [
        Index(value = ["bookId", "position"]),
    ],
)
data class DraftChapterEntity(
    val bookId: String,
    val chapterId: String,
    val position: Int,
    val title: String,
    val kind: String,
    val text: String,
    val source: String?,
    val picturesJson: String,
    val extraJson: String,
    val updatedAt: Long,
)

@Entity(
    tableName = "backup_snapshots",
    indices = [Index(value = ["bookId", "createdAt"])],
)
data class BackupSnapshotEntity(
    @PrimaryKey(autoGenerate = true)
    val id: Long = 0,
    val bookId: String,
    val title: String,
    val reason: String,
    val filePath: String,
    val sizeBytes: Long,
    val createdAt: Long,
)

data class DraftProjectSummary(
    val bookId: String,
    val title: String,
    val targetUri: String,
    val targetName: String,
    val chapterCount: Int,
    val totalChars: Int,
    val dirty: Boolean,
    val updatedAt: Long,
)

@Entity(
    tableName = "global_inserted_pictures",
    primaryKeys = ["bookId", "path"],
    indices = [
        Index(value = ["hash"]),
        Index(value = ["bookId"]),
    ],
)
data class GlobalInsertedPictureEntity(
    val bookId: String,
    val path: String,
    val hash: String,
    val bookTitle: String,
    val chapterId: String,
    val chapterTitle: String,
    val line: Int,
    val width: Int,
    val height: Int,
    val updatedAt: Long,
)
