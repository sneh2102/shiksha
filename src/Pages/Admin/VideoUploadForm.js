import React, { useState } from 'react';
import { useDropzone } from 'react-dropzone';
import './VideoUploadForm.css';
import useVideo from '../../Hooks/useVideo';
import { toast } from 'react-hot-toast';
import { Link, useNavigate } from 'react-router-dom';
import { AuthContext } from '../../Context/AuthContext';
import axios from 'axios';

const VideoUploadForm = () => {
  const { addVideo } = useVideo();
  const [file, setFile] = useState(null);
  const [thumbnail, setThumbnail] = useState(null);
  const [title, setTitle] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ video: 0, thumbnail: 0 });
  const navigate = useNavigate();
  const { logout, setStatus, idToken } = React.useContext(AuthContext);

  const { getRootProps: getVideoRootProps, getInputProps: getVideoInputProps } = useDropzone({
    accept: 'video/*',
    onDrop: (acceptedFiles) => {
      setFile(acceptedFiles[0]);
    },
  });

  const { getRootProps: getThumbnailRootProps, getInputProps: getThumbnailInputProps } = useDropzone({
    accept: 'image/*',
    onDrop: (acceptedFiles) => {
      setThumbnail(acceptedFiles[0]);
    },
  });

  /**
   * Get presigned URL from backend Lambda function
   */
const getPresignedUrl = async (fileName, fileType, uploadType) => {
  try {
    console.log('📤 Requesting presigned URL for:', { fileName, fileType, uploadType });
    
    const response = await axios.post(
      `${process.env.REACT_APP_API_GATEWAY}/videos/presigned-url`,
      { fileName, fileType, uploadType },
      {
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
      }
    );

    console.log('📥 Presigned URL response:', response.data);
    
    // API Gateway wraps Lambda response in a body field
    const data = response.data.body 
      ? JSON.parse(response.data.body)  // ← NEW: Parse the body string
      : response.data;
    
    console.log('📋 Parsed data:', data);
    
    if (!data.uploadURL) {
      console.error('❌ Missing uploadURL in response:', data);
      throw new Error('Server did not return upload URL');
    }

    return data;
  } catch (error) {
    console.error('❌ Error getting presigned URL:', error);
    console.error('Error details:', error.response?.data);
    throw error;
  }
};

  /**
   * Upload file directly to S3 using presigned URL
   */
  const uploadToS3 = async (presignedUrl, file, progressType) => {
    try {
      await axios.put(presignedUrl, file, {
        headers: {
          'Content-Type': file.type,
        },
        onUploadProgress: (progressEvent) => {
          const percentCompleted = Math.round(
            (progressEvent.loaded * 100) / progressEvent.total
          );
          setUploadProgress((prev) => ({
            ...prev,
            [progressType]: percentCompleted,
          }));
        },
      });
    } catch (error) {
      console.error(`Error uploading ${progressType}:`, error);
      throw error;
    }
  };

  /**
   * Main upload handler - orchestrates the entire upload process
   */
  const handleUpload = async () => {
    // Validation
    if (!file || !thumbnail || !title) {
      toast.error('Please provide all required fields');
      return;
    }

    setUploading(true);
    setUploadProgress({ video: 0, thumbnail: 0 });

    try {
      // Step 1: Get presigned URLs for both video and thumbnail
      toast.loading('Preparing upload...', { id: 'upload-toast' });

      const [videoPresignedData, thumbnailPresignedData] = await Promise.all([
        getPresignedUrl(file.name, file.type, 'video'),
        getPresignedUrl(thumbnail.name, thumbnail.type, 'thumbnail'),
      ]);

      // Step 2: Upload files directly to S3 using presigned URLs
      toast.loading('Uploading files...', { id: 'upload-toast' });

      await Promise.all([
        uploadToS3(videoPresignedData.uploadURL, file, 'video'),
        uploadToS3(thumbnailPresignedData.uploadURL, thumbnail, 'thumbnail'),
      ]);

      // Step 3: Save metadata to DynamoDB via Lambda
      toast.loading('Saving video metadata...', { id: 'upload-toast' });

      await addVideo({
        title,
        vKey: videoPresignedData.key,
        tKey: thumbnailPresignedData.key,
      });

      toast.success('Video uploaded successfully!', { id: 'upload-toast' });

      // Reset form
      setFile(null);
      setThumbnail(null);
      setTitle('');
      setUploadProgress({ video: 0, thumbnail: 0 });

      // Optional: Navigate to dashboard after successful upload
      setTimeout(() => {
        navigate('/dashboard');
      }, 1500);
    } catch (error) {
      console.error('Upload error:', error);
      toast.error(
        error.response?.data?.error || 'Failed to upload video. Please try again.',
        { id: 'upload-toast' }
      );
    } finally {
      setUploading(false);
    }
  };

  return (
    <>
      <header className="dark-mode">
        <div className="logo-search">
          <span style={{ fontWeight: 'bold' }}>Shiksha</span>
        </div>
        <div className="user-actions">
          <ul>
            <li>
              <Link to="/dashboard">Dashboard</Link>
            </li>
            <li>
              <Link to="/upload">Upload</Link>
            </li>
            <li
              onClick={() => {
                logout();
                setStatus(false);
                navigate('/');
              }}
            >
              Logout
            </li>
          </ul>
        </div>
      </header>

      <div className="upload-form">
        <div className="form-group">
          <input
            type="text"
            placeholder="Enter video title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="form-input"
            disabled={uploading}
          />
        </div>

        {/* Video Upload Zone */}
        <div {...getVideoRootProps()} className="dropzone">
          <input {...getVideoInputProps()} disabled={uploading} />
          {file ? (
            <div>
              <p>{file.name}</p>
              <video src={URL.createObjectURL(file)} controls style={{ maxWidth: '100%' }} />
              {uploading && uploadProgress.video > 0 && (
                <div className="progress-bar">
                  <div
                    className="progress-fill"
                    style={{ width: `${uploadProgress.video}%` }}
                  >
                    {uploadProgress.video}%
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p>Drag and drop video file here, or click to select</p>
          )}
        </div>

        {/* Thumbnail Upload Zone */}
        <div {...getThumbnailRootProps()} className="dropzone">
          <input {...getThumbnailInputProps()} disabled={uploading} />
          {thumbnail ? (
            <div>
              <p>{thumbnail.name}</p>
              <img
                src={URL.createObjectURL(thumbnail)}
                alt="Thumbnail"
                style={{ maxWidth: '100%', maxHeight: '200px' }}
              />
              {uploading && uploadProgress.thumbnail > 0 && (
                <div className="progress-bar">
                  <div
                    className="progress-fill"
                    style={{ width: `${uploadProgress.thumbnail}%` }}
                  >
                    {uploadProgress.thumbnail}%
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p>Drag and drop thumbnail image here, or click to select</p>
          )}
        </div>

        <button onClick={handleUpload} className="upload-button" disabled={uploading}>
          {uploading ? 'Uploading...' : 'Upload Video'}
        </button>

        {uploading && (
          <div className="upload-status">
            <p>Video: {uploadProgress.video}%</p>
            <p>Thumbnail: {uploadProgress.thumbnail}%</p>
          </div>
        )}
      </div>
    </>
  );
};

export default VideoUploadForm;
