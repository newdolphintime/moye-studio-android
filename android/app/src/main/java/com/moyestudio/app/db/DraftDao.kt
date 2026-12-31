package com.moyestudio.app.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.Upsert

@Dao
interface DraftDao {

    @Query("SELECT * FROM draft_projects WHERE bookId = :bookId LIMIT 1")
    suspend fun getProject(bookId: String): DraftProjectEntity?

    @Upsert
    suspend fun upsertProject(project: DraftProjectEntity)

    @Query(
        """
        UPDATE draft_projects
        SET editorStateJson = :editorStateJson,
            chapterOrderJson = :chapterOrderJson,
            chapterCount = :chapterCount,
            totalChars = :totalChars,
            dirty = :dirty,
            updatedAt = :updatedAt
        WHERE bookId = :bookId
        """
    )
    suspend fun updateProjectIncremental(
        bookId: String,
        editorStateJson: String,
        chapterOrderJson: String,
        chapterCount: Int,
        totalChars: Int,
        dirty: Boolean,
        updatedAt: Long,
    )

    @Query(
        """
        UPDATE draft_projects
        SET dirty = :dirty,
            targetUri = :targetUri,
            targetName = :targetName,
            updatedAt = :updatedAt
        WHERE bookId = :bookId
        """
    )
    suspend fun updateProjectSaveState(
        bookId: String,
        dirty: Boolean,
        targetUri: String,
        targetName: String,
        updatedAt: Long,
    )

    @Query("UPDATE draft_projects SET dirty = :dirty, updatedAt = :updatedAt WHERE bookId = :bookId")
    suspend fun setProjectDirty(bookId: String, dirty: Boolean, updatedAt: Long)

    @Query("DELETE FROM draft_projects WHERE bookId = :bookId")
    suspend fun deleteProject(bookId: String)

    @Query(
        """
        SELECT bookId, title, targetUri, targetName, chapterCount, totalChars, dirty, updatedAt
        FROM draft_projects
        WHERE dirty = 1
        ORDER BY updatedAt DESC
        """
    )
    suspend fun listDirtyDrafts(): List<DraftProjectSummary>

    @Query(
        """
        SELECT bookId, title, targetUri, targetName, chapterCount, totalChars, dirty, updatedAt
        FROM draft_projects
        ORDER BY updatedAt DESC
        LIMIT :limit
        """
    )
    suspend fun listRecentProjects(limit: Int = 20): List<DraftProjectSummary>

    @Upsert
    suspend fun upsertChapters(chapters: List<DraftChapterEntity>)

    @Query("SELECT * FROM draft_chapters WHERE bookId = :bookId ORDER BY position ASC")
    suspend fun getChaptersForBook(bookId: String): List<DraftChapterEntity>

    @Query("SELECT chapterId FROM draft_chapters WHERE bookId = :bookId")
    suspend fun getChapterIdsForBook(bookId: String): List<String>

    @Query("DELETE FROM draft_chapters WHERE bookId = :bookId AND chapterId IN (:chapterIds)")
    suspend fun deleteChaptersByIds(bookId: String, chapterIds: List<String>)

    @Query("DELETE FROM draft_chapters WHERE bookId = :bookId")
    suspend fun deleteAllChaptersForBook(bookId: String)

    @Query("SELECT COALESCE(SUM(LENGTH(text)), 0) FROM draft_chapters WHERE bookId = :bookId")
    suspend fun sumChapterTextLength(bookId: String): Int

    @Query("SELECT COUNT(*) FROM draft_chapters WHERE bookId = :bookId")
    suspend fun countChapters(bookId: String): Int

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun insertBackup(backup: BackupSnapshotEntity): Long

    @Query("SELECT * FROM backup_snapshots WHERE bookId = :bookId ORDER BY createdAt DESC")
    suspend fun listBackupsForBook(bookId: String): List<BackupSnapshotEntity>

    @Query("SELECT * FROM backup_snapshots ORDER BY createdAt DESC LIMIT :limit")
    suspend fun listAllBackups(limit: Int = 30): List<BackupSnapshotEntity>

    @Query("SELECT * FROM backup_snapshots WHERE id = :backupId LIMIT 1")
    suspend fun getBackup(backupId: Long): BackupSnapshotEntity?

    @Query("DELETE FROM backup_snapshots WHERE id IN (:ids)")
    suspend fun deleteBackupsByIds(ids: List<Long>)

    // ---------- Global Shared Inserted Pictures (active inserted only, deleted NOT shared) ----------

    @Query("SELECT * FROM global_inserted_pictures ORDER BY updatedAt DESC")
    suspend fun listAllGlobalInsertedPictures(): List<GlobalInsertedPictureEntity>

    @Query("SELECT COUNT(*) FROM global_inserted_pictures")
    suspend fun countGlobalInsertedPictures(): Int

    @Upsert
    suspend fun upsertGlobalInsertedPictures(items: List<GlobalInsertedPictureEntity>)

    @Query("DELETE FROM global_inserted_pictures WHERE bookId = :bookId")
    suspend fun deleteGlobalInsertedPicturesForBook(bookId: String)

    @Query("DELETE FROM global_inserted_pictures WHERE bookId = :bookId AND path = :path")
    suspend fun deleteGlobalInsertedPicture(bookId: String, path: String)
}
